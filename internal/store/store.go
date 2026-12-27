// Package store is one household's documents: JSON in memory, saved to db.json, with live updates.
package store

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/bxker/vesta/internal/statefile"
)

const (
	MaxDoc   = 256 << 10
	maxStore = 50 << 20
)

// doc is one document as stored: its JSON untouched, and when it was written (ms).
type doc struct {
	Data json.RawMessage `json:"data"`
	T    int64           `json:"t"`
}

func (d doc) size() int { return len(d.Data) + 28 } // {"data":…,"t":1234567890123}

// Store keeps every document in memory and in one file, db.json, replaced atomically
// shortly after a change. The format is {"v":1,"savedAt":…,"docs":{path:{data,t}}}.
type Store struct {
	file    *statefile.File
	mu      sync.RWMutex
	docs    map[string]doc
	size    int
	clients map[chan []byte]struct{}
}

var errFull = errors.New("store is full")

func Open(dir string) (*Store, error) {
	s := &Store{docs: map[string]doc{}, clients: map[chan []byte]struct{}{}}
	s.file = statefile.New(filepath.Join(dir, "db.json"), 0o644, s.encode)
	raw, err := s.file.Read()
	if errors.Is(err, fs.ErrNotExist) {
		return s, nil
	}
	if err != nil {
		return nil, err
	}
	var f struct {
		Docs map[string]doc `json:"docs"`
	}
	if err := json.Unmarshal(raw, &f); err != nil {
		return nil, fmt.Errorf("db.json unreadable, refusing to start so nothing is overwritten: %w", err)
	}
	for k, d := range f.Docs {
		s.docs[k] = d
		s.size += d.size()
	}
	return s, nil
}

func (s *Store) encode() ([]byte, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return statefile.Marshal(map[string]any{"v": 1, "savedAt": time.Now().UTC().Format("2006-01-02T15:04:05.000Z"), "docs": s.docs})
}

func (s *Store) Flush() error { return s.file.Flush() }

func (s *Store) Count() int {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return len(s.docs)
}

func (s *Store) All() map[string]json.RawMessage {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make(map[string]json.RawMessage, len(s.docs))
	for k, d := range s.docs {
		out[k] = d.Data
	}
	return out
}

func (s *Store) Get(path string) json.RawMessage {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.docs[path].Data
}

// Put writes a document and returns what was there before.
func (s *Store) Put(path string, data json.RawMessage) (before json.RawMessage, t int64, err error) {
	return s.PutIf(path, data, nil)
}

// PutIf writes a document if check, given what is there now (nil if nothing), returns nil.
func (s *Store) PutIf(path string, data json.RawMessage, check func(old json.RawMessage) error) (before json.RawMessage, t int64, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	d := doc{Data: data, T: time.Now().UnixMilli()}
	old, had := s.docs[path]
	if check != nil {
		if err := check(old.Data); err != nil {
			return nil, 0, err
		}
	}
	size := s.size + d.size()
	if had {
		size -= old.size()
	}
	if size > maxStore {
		return nil, 0, errFull
	}
	s.docs[path], s.size = d, size
	s.file.Changed()
	s.broadcast(path, data, d.T)
	return old.Data, d.T, nil
}

func (s *Store) Remove(path string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	old, had := s.docs[path]
	if !had {
		return
	}
	delete(s.docs, path)
	s.size -= old.size()
	s.file.Changed()
	s.broadcast(path, nil, time.Now().UnixMilli())
}

// Items returns every items/<id> document with its id, in a stable order.
func (s *Store) Items() []Item {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var out []Item
	for k, d := range s.docs {
		id, ok := strings.CutPrefix(k, "items/")
		if !ok {
			continue
		}
		var it Item
		if json.Unmarshal(d.Data, &it) == nil && it != nil {
			it["id"] = id
			out = append(out, it)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Str("id") < out[j].Str("id") })
	return out
}

/* ---------- live updates ---------- */

func (s *Store) Subscribe() (chan []byte, func()) {
	c := make(chan []byte, 256)
	s.mu.Lock()
	s.clients[c] = struct{}{}
	s.mu.Unlock()
	return c, func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		if _, ok := s.clients[c]; ok {
			delete(s.clients, c)
			close(c)
		}
	}
}

// broadcast runs under the write lock, so every client sees changes in order. A client
// too slow to keep up is dropped: its browser reconnects and loads everything again.
func (s *Store) broadcast(path string, data json.RawMessage, t int64) {
	msg, err := statefile.Marshal(struct {
		Path string          `json:"path"`
		Data json.RawMessage `json:"data"`
		T    int64           `json:"t"`
	}{path, data, t})
	if err != nil {
		log.Println("broadcast:", err)
		return
	}
	for c := range s.clients {
		select {
		case c <- msg:
		default:
			delete(s.clients, c)
			close(c)
		}
	}
}

/* ---------- paths and JSON ---------- */

var segment = regexp.MustCompile(`^[A-Za-z0-9_\-.~:@+]{1,200}$`)

// ValidPath: collection/document pairs, two to sixteen segments.
func ValidPath(path string) bool {
	segs := strings.Split(path, "/")
	if len(segs) < 2 || len(segs) > 16 || len(segs)%2 != 0 {
		return false
	}
	for _, s := range segs {
		if !segment.MatchString(s) || s == "." || s == ".." {
			return false
		}
	}
	return true
}

// Object returns raw as a compact JSON object, or an error if it is anything else.
func Object(raw []byte) (json.RawMessage, error) {
	raw = bytes.ToValidUTF8(raw, []byte("\uFFFD"))
	var b bytes.Buffer
	if err := json.Compact(&b, raw); err != nil {
		return nil, errors.New("body is not JSON")
	}
	if b.Len() == 0 || b.Bytes()[0] != '{' {
		return nil, errors.New("body must be an object")
	}
	return b.Bytes(), nil
}
