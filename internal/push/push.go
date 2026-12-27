// Package push sends notifications to phones and browsers.
//
// Web push: VAPID keys, subscriptions, message encryption (RFC 8291, aes128gcm) and
// sending. What gets sent, in the server's time zone (TZ):
//   - events with a start time: at the event's reminder (default 10 minutes before)
//   - tasks with a due time: at that time
//   - a morning summary at 8:00: all-day events, tasks, bills and house jobs due today
//   - "changes by others": what another person added or finished, gathered for a minute
//
// Items with people assigned go only to those people's devices; unassigned items go to
// everyone. A device belongs to whoever is signed in on it, and gets notifications from each
// of their households. A device that was signed out, or whose owner left, gets nothing.
package push

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"math/big"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/bxker/vesta/internal/account"
	"github.com/bxker/vesta/internal/b64"
	"github.com/bxker/vesta/internal/household"
	"github.com/bxker/vesta/internal/reminder"
	"github.com/bxker/vesta/internal/statefile"
)

type Prefs struct {
	Reminders bool `json:"reminders"`
	Changes   bool `json:"changes"`
}

type Subscription struct {
	Endpoint string `json:"endpoint"`
	Keys     struct {
		P256dh string `json:"p256dh"`
		Auth   string `json:"auth"`
	} `json:"keys"`
}

// Device is a subscription as kept in push.json.
type Device struct {
	Subscription
	Account string `json:"account"` // empty on devices from before accounts, which get nothing
	Session string `json:"session"`
	Prefs   Prefs  `json:"prefs"`
	Created int64  `json:"created"`
}

// target is a device, seen from one household.
type target struct {
	Device
	to account.Contact
}

func (t target) isFor(who []string) bool {
	return len(who) == 0 || t.to.Person == "" || slices.Contains(who, t.to.Person)
}

type message struct {
	Title  string     `json:"title"`
	Body   string     `json:"body"`
	Tag    string     `json:"tag,omitempty"`
	URL    string     `json:"url"`
	Sealed *sealedRef `json:"sealed,omitempty"` // a prepared notice, for the test
}

type Result struct {
	Status int    `json:"status"`
	Error  string `json:"error,omitempty"`
}

type Service struct {
	PublicKey string
	key       *ecdsa.PrivateKey
	subject   string
	homes     *household.Homes
	client    *http.Client
	file      *statefile.File
	gather    time.Duration // how long changes by others are collected
	later     time.Duration // how long a test waits when asked to, so the app can be closed first

	mu       sync.Mutex
	st       pushState
	tokens   map[string]token
	pending  map[author][]logEntry
	waiting  map[string]bool      // endpoints with a test waiting to go
	notified map[string]time.Time // household/account -> when its device last sent a change
}

type pushState struct {
	Subs     []Device                `json:"subs"`
	Sent     map[string]int64        `json:"sent"` // notice key -> when (ms)
	LastRun  int64                   `json:"lastRun"`
	Prepared map[string]*preparedSet `json:"prepared,omitempty"` // by household
	Compared map[string]*comparison  `json:"compared,omitempty"` // by household
}

type token struct {
	value string
	exp   time.Time
}

func Open(dir, subject string, hs *household.Homes) (*Service, error) {
	p := &Service{subject: subject, homes: hs, gather: time.Minute, later: 20 * time.Second, tokens: map[string]token{}, pending: map[author][]logEntry{}, waiting: map[string]bool{}, notified: map[string]time.Time{},
		client: &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
	p.file = statefile.New(filepath.Join(dir, "push.json"), 0o600, func() ([]byte, error) {
		p.mu.Lock()
		defer p.mu.Unlock()
		return statefile.Marshal(p.st)
	})
	raw, err := p.file.Read()
	if err == nil {
		err = json.Unmarshal(raw, &p.st)
	}
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, fmt.Errorf("push.json unreadable: %w", err)
	}
	if p.st.Subs == nil {
		p.st.Subs = []Device{}
	}
	if p.st.Sent == nil {
		p.st.Sent = map[string]int64{}
	}
	if p.st.Prepared == nil {
		p.st.Prepared = map[string]*preparedSet{}
	}
	if p.st.Compared == nil {
		p.st.Compared = map[string]*comparison{}
	}
	if p.key, err = vapidKey(filepath.Join(dir, "vapid.json")); err != nil {
		return nil, fmt.Errorf("vapid.json: %w", err)
	}
	pub, err := p.key.PublicKey.ECDH()
	if err != nil {
		return nil, err
	}
	p.PublicKey = b64.Encode(pub.Bytes())
	return p, nil
}

func (p *Service) Flush() error { return p.file.Flush() }

/* ---------- keys and tokens ---------- */

// vapidKey loads the key pair that identifies this server to push services, or makes it on
// first start. A new pair would silently cut off every subscribed device, so an
// unreadable file is an error, never replaced.
func vapidKey(path string) (*ecdsa.PrivateKey, error) {
	type jwk struct {
		Kty string `json:"kty"`
		Crv string `json:"crv"`
		X   string `json:"x"`
		Y   string `json:"y"`
		D   string `json:"d"`
	}
	var f struct {
		JWK jwk `json:"jwk"`
	}
	raw, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
		if err != nil {
			return nil, err
		}
		f.JWK = jwk{"EC", "P-256", b64.Encode(k.X.FillBytes(make([]byte, 32))), b64.Encode(k.Y.FillBytes(make([]byte, 32))), b64.Encode(k.D.FillBytes(make([]byte, 32)))}
		b, err := statefile.Marshal(f)
		if err != nil {
			return nil, err
		}
		return k, statefile.WriteAtomic(path, b, 0o600)
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(raw, &f); err != nil {
		return nil, err
	}
	d, x, y := b64.Decode(f.JWK.D), b64.Decode(f.JWK.X), b64.Decode(f.JWK.Y)
	priv, err := ecdh.P256().NewPrivateKey(d)
	if err != nil {
		return nil, err
	}
	if !bytes.Equal(priv.PublicKey().Bytes(), slices.Concat([]byte{4}, x, y)) {
		return nil, errors.New("public and private key don't match")
	}
	return &ecdsa.PrivateKey{D: new(big.Int).SetBytes(d), PublicKey: ecdsa.PublicKey{Curve: elliptic.P256(), X: new(big.Int).SetBytes(x), Y: new(big.Int).SetBytes(y)}}, nil
}

// token is the signed JWT (ES256) a push service checks, reused until near its end.
func (p *Service) token(aud string) (string, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if t := p.tokens[aud]; time.Until(t.exp) > time.Hour {
		return t.value, nil
	}
	exp := time.Now().Add(12 * time.Hour)
	claims, err := statefile.Marshal(map[string]any{"aud": aud, "exp": exp.Unix(), "sub": p.subject})
	if err != nil {
		return "", err
	}
	unsigned := b64.Encode([]byte(`{"typ":"JWT","alg":"ES256"}`)) + "." + b64.Encode(claims)
	sum := sha256.Sum256([]byte(unsigned))
	r, s, err := ecdsa.Sign(rand.Reader, p.key, sum[:])
	if err != nil {
		return "", err
	}
	v := unsigned + "." + b64.Encode(append(r.FillBytes(make([]byte, 32)), s.FillBytes(make([]byte, 32))...))
	p.tokens[aud] = token{v, exp}
	return v, nil
}

/* ---------- encryption (RFC 8291) ---------- */

func mac(key []byte, parts ...[]byte) []byte {
	h := hmac.New(sha256.New, key)
	for _, b := range parts {
		h.Write(b)
	}
	return h.Sum(nil)
}

func encrypt(payload []byte, p256dh, auth string) ([]byte, error) {
	secret := b64.Decode(auth)
	theirs, err := ecdh.P256().NewPublicKey(b64.Decode(p256dh))
	if err != nil || len(secret) != 16 {
		return nil, errors.New("bad subscription keys")
	}
	ours, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	shared, err := ours.ECDH(theirs)
	if err != nil {
		return nil, err
	}
	salt := make([]byte, 16)
	rand.Read(salt)
	pub := ours.PublicKey().Bytes()
	ikm := mac(mac(secret, shared), []byte("WebPush: info\x00"), theirs.Bytes(), pub, []byte{1})
	prk := mac(salt, ikm)
	cek := mac(prk, []byte("Content-Encoding: aes128gcm\x00\x01"))[:16]
	nonce := mac(prk, []byte("Content-Encoding: nonce\x00\x01"))[:12]
	block, err := aes.NewCipher(cek)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	out := binary.BigEndian.AppendUint32(salt, 4096)
	out = append(append(out, byte(len(pub))), pub...)
	return gcm.Seal(out, nonce, append(slices.Clone(payload), 2), nil), nil
}

/* ---------- sending ---------- */

// Only real push services: the endpoint comes from a browser, and must not turn this
// server into a way to send requests anywhere else.
var pushHosts = regexp.MustCompile(`(^|\.)push\.apple\.com$|^fcm\.googleapis\.com$|(^|\.)push\.services\.mozilla\.com$|(^|\.)notify\.windows\.com$`)

func okEndpoint(s string) bool {
	u, err := url.Parse(s)
	return err == nil && u.Scheme == "https" && u.User == nil && (u.Port() == "" || u.Port() == "443") && pushHosts.MatchString(strings.ToLower(u.Hostname()))
}

var notTopic = regexp.MustCompile(`[^A-Za-z0-9_-]`)

func (p *Service) send(ctx context.Context, d Device, m message, urgency string) Result {
	fail := func(err error) Result {
		log.Println("push: send error", err)
		return Result{Error: err.Error()}
	}
	payload, err := statefile.Marshal(m)
	if err != nil {
		return fail(err)
	}
	sealed, err := encrypt(payload, d.Keys.P256dh, d.Keys.Auth)
	if err != nil {
		return fail(err)
	}
	u, err := url.Parse(d.Endpoint)
	if err != nil {
		return fail(errors.New("bad endpoint"))
	}
	jwt, err := p.token(u.Scheme + "://" + u.Host)
	if err != nil {
		return fail(err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, d.Endpoint, bytes.NewReader(sealed))
	if err != nil {
		return fail(errors.New("bad endpoint"))
	}
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("Content-Encoding", "aes128gcm")
	req.Header.Set("TTL", "86400")
	req.Header.Set("Urgency", urgency)
	req.Header.Set("Authorization", "vapid t="+jwt+", k="+p.PublicKey)
	if topic := notTopic.ReplaceAllString(m.Tag, ""); topic != "" {
		if len(topic) > 32 {
			topic = account.Hash(topic)[:32]
		}
		req.Header.Set("Topic", topic)
	}
	res, err := p.client.Do(req)
	if err != nil {
		var ue *url.Error // its text holds the endpoint, which is a secret
		if errors.As(err, &ue) {
			err = ue.Err
		}
		return fail(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(res.Body, 200))
	switch {
	case res.StatusCode == 404 || res.StatusCode == 410:
		p.Unsubscribe(d.Endpoint)
		log.Println("push: subscription gone, removed")
	case res.StatusCode >= 300:
		log.Printf("push: send failed %d %q", res.StatusCode, b)
	default:
		b = nil
	}
	return Result{res.StatusCode, strings.ToValidUTF8(string(b), "")}
}

/* ---------- subscriptions ---------- */

func (p *Service) Find(endpoint string) (Device, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, d := range p.st.Subs {
		if d.Endpoint == endpoint {
			return d, true
		}
	}
	return Device{}, false
}

// targets lists the devices a household's notifications may go to.
func (p *Service) targets(hid string, wanted func(Prefs) bool) []target {
	reach := p.homes.Accounts.Reach(hid)
	p.mu.Lock()
	defer p.mu.Unlock()
	var out []target
	for _, d := range p.st.Subs {
		if c, ok := reach[d.Session]; ok && c.Account == d.Account && wanted(d.Prefs) {
			out = append(out, target{d, c})
		}
	}
	return out
}

func (p *Service) Subscribe(s Subscription, by account.Session, pr Prefs) bool {
	if !okEndpoint(s.Endpoint) {
		return false
	}
	if _, err := encrypt([]byte("x"), s.Keys.P256dh, s.Keys.Auth); err != nil {
		return false
	}
	d := Device{Subscription: s, Account: by.Account, Session: by.ID, Prefs: pr, Created: time.Now().UnixMilli()}
	p.mu.Lock()
	defer p.mu.Unlock()
	kept := []Device{}
	for _, old := range p.st.Subs {
		if old.Endpoint == s.Endpoint {
			d.Created = old.Created
		} else {
			kept = append(kept, old)
		}
	}
	kept = append(kept, d)
	p.st.Subs = kept[max(0, len(kept)-200):]
	p.file.Changed()
	return true
}

func (p *Service) Unsubscribe(endpoint string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.st.Subs = slices.DeleteFunc(slices.Clone(p.st.Subs), func(d Device) bool { return d.Endpoint == endpoint })
	p.file.Changed()
}

func (p *Service) Test(ctx context.Context, d Device) Result {
	return p.send(ctx, d, message{"Vesta", "Notifications are on for this device.", "test", "/", p.sample(d, time.Now())}, "high")
}

// TestLater sends the test after a short wait, so it can be tried with the app closed: that
// is how real notifications arrive. One at a time per device.
func (p *Service) TestLater(d Device) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.waiting[d.Endpoint] {
		return
	}
	p.waiting[d.Endpoint] = true
	time.AfterFunc(p.later, func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		if res := p.Test(ctx, d); res.Status < 200 || res.Status >= 300 {
			log.Printf("push: a delayed test failed: %d %s", res.Status, res.Error)
		}
		p.mu.Lock()
		delete(p.waiting, d.Endpoint)
		p.mu.Unlock()
	})
}

/* ---------- reminders ---------- */

func (p *Service) Run(ctx context.Context) {
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			p.tick(ctx, time.Now())
		}
	}
}

// tick sends what became due since the last run, at most 15 minutes back after a restart.
func (p *Service) tick(ctx context.Context, now time.Time) {
	p.mu.Lock()
	from := time.UnixMilli(max(p.st.LastRun, now.Add(-15*time.Minute).UnixMilli()))
	p.st.LastRun = now.UnixMilli()
	for k, t := range p.st.Sent {
		if t < now.AddDate(0, 0, -3).UnixMilli() {
			delete(p.st.Sent, k)
		}
	}
	p.mu.Unlock()
	p.file.Changed()
	for _, h := range p.homes.Accounts.All() {
		targets := p.targets(h.ID, func(pr Prefs) bool { return pr.Reminders })
		switch {
		case len(targets) == 0:
		case h.Encrypted:
			p.sendPrepared(ctx, h, targets, from, now)
		default:
			p.remind(ctx, h, targets, from, now)
		}
	}
	p.file.Changed()
}

func (p *Service) remind(ctx context.Context, h account.Household, targets []target, from, now time.Time) {
	hm, err := p.homes.Get(h)
	if err != nil {
		log.Println("reminders:", err)
		return
	}
	due := reminder.Due(hm.Items(), from, now)
	p.compare(h, targets, due, from, now)
	for _, n := range due {
		key := scoped(h, n.Key)
		p.mu.Lock()
		_, sent := p.st.Sent[key]
		p.st.Sent[key] = now.UnixMilli()
		p.mu.Unlock()
		if sent {
			continue
		}
		for _, d := range targets {
			if n.Lines == nil {
				if d.isFor(n.Who) {
					p.notify(ctx, h, d, message{Title: n.Title, Body: n.Body, Tag: n.Tag, URL: n.URL}, "high")
				}
				continue
			}
			var mine []string
			for _, l := range n.Lines {
				if d.isFor(l.Who) {
					mine = append(mine, l.Text)
				}
			}
			if len(mine) == 0 {
				continue
			}
			title := "Today"
			if len(mine) > 1 {
				title = fmt.Sprintf("Today: %d things", len(mine))
			}
			p.notify(ctx, h, d, message{Title: title, Body: listed(mine, 6), Tag: n.Tag, URL: n.URL}, "normal")
		}
	}
}

// scoped keeps two households' notices apart. The first one's keys stay as they were
// before there were several, so an update never repeats a reminder.
func scoped(h account.Household, key string) string {
	if h.Dir == "" {
		return key
	}
	return h.ID + ":" + key
}

// notify sends a household's message, opening that household when the person has several.
func (p *Service) notify(ctx context.Context, h account.Household, t target, m message, urgency string) {
	m.Tag = scoped(h, m.Tag)
	if t.to.Several {
		m.URL = "/?h=" + h.ID + strings.TrimPrefix(m.URL, "/")
	}
	p.send(ctx, t.Device, m, urgency)
}

func listed(lines []string, most int) string {
	if len(lines) <= most {
		return strings.Join(lines, "\n")
	}
	return strings.Join(lines[:most], "\n") + fmt.Sprintf("\n+%d more", len(lines)-most)
}

/* ---------- changes by others ---------- */

// logDoc is a log/<day>_<person> document: what one person did that day.
type logDoc struct {
	Who     string     `json:"who"`
	Entries []logEntry `json:"entries"`
}

type logEntry struct {
	T      float64 `json:"t"`
	Action string  `json:"a"`
	Kind   string  `json:"k"`
	ID     string  `json:"id"`
	Title  string  `json:"title"`
	Detail string  `json:"d"`
}

func (e logEntry) key() string { return fmt.Sprint(e.T, "|", e.ID, "|", e.Action) }

var (
	quiet = map[string]bool{"edited": true, "viewed": true, "claimed": true, "moved": true, "snoozed": true, "restored": true}
	verbs = map[string]string{"completed": "Finished", "done": "Finished", "deleted": "Removed"}
)

// author is who made changes: the account that sent them, and the name they go by.
type author struct {
	household, account, person string
}

func (p *Service) OnLog(h account.Household, account string, data, before json.RawMessage) {
	var now, old logDoc
	if json.Unmarshal(data, &now) != nil || now.Who == "" {
		return
	}
	if before != nil {
		_ = json.Unmarshal(before, &old) // unreadable: everything counts as new
	}
	seen := map[string]bool{}
	for _, e := range old.Entries {
		seen[e.key()] = true
	}
	var fresh []logEntry
	for _, e := range now.Entries {
		if !seen[e.key()] && !quiet[e.Action] && e.Action != "" && e.Title != "" && e.Kind != "home" {
			fresh = append(fresh, e)
		}
	}
	if len(fresh) == 0 {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	by := author{h.ID, account, now.Who}
	if _, waiting := p.pending[by]; !waiting {
		time.AfterFunc(p.gather, func() { p.sendChanges(h, by) })
	}
	p.pending[by] = append(p.pending[by], fresh...)
}

func (p *Service) sendChanges(h account.Household, by author) {
	p.mu.Lock()
	entries := p.pending[by]
	delete(p.pending, by)
	p.mu.Unlock()
	hm, err := p.homes.Get(h)
	if err != nil {
		log.Println("changes:", err)
		return
	}
	var home struct {
		People []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"people"`
	}
	if raw := hm.Get("home/settings"); raw != nil {
		_ = json.Unmarshal(raw, &home) // unreadable: "Someone"
	}
	name := "Someone"
	for _, x := range home.People {
		if x.ID == by.person && x.Name != "" {
			name = x.Name
		}
	}
	var lines []string
	for _, e := range entries {
		verb := verbs[e.Action]
		if verb == "" {
			r := []rune(e.Action)
			verb = strings.ToUpper(string(r[:1])) + string(r[1:])
		}
		l := verb + " " + e.Title
		if e.Action == "paid" && e.Detail != "" {
			l += " · " + e.Detail
		}
		lines = append(lines, l)
	}
	m := message{Title: name, Body: listed(lines, 5), Tag: "chg-" + by.person, URL: "/#activity"}
	for _, d := range p.targets(h.ID, func(pr Prefs) bool { return pr.Changes }) {
		if d.to.Account != by.account {
			p.notify(context.Background(), h, d, m, "normal")
		}
	}
}
