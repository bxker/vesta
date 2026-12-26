// Package backup writes nightly archives of all data, and puts one back.
//
// Backups, in VESTA_BACKUP_DIR (best on another volume than the data; off when not set):
//
//	vesta-2027-01-04.tar.gz                every night at 3:00, or as soon as Vesta runs after that
//	vesta-2027-01-04-before-1.3.0.tar.gz   the first time a new version starts
//	vesta-2027-01-04-before-restore-….tar.gz
//	photos/                               one copy of every photo (they never change)
//
// Each archive holds every JSON file under DATA_DIR, by the same paths. They are deleted after
// backupDays, but only once a newer one was written and read back.
package backup

import (
	"archive/tar"
	"cmp"
	"compress/gzip"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
)

const (
	backupHour = 3
	backupDays = 30
)

var (
	backupName = regexp.MustCompile(`^(?:vesta|pino)-(\d{4}-\d\d-\d\d)(-[A-Za-z0-9.-]+)?\.tar\.gz$`)
	dataFile   = regexp.MustCompile(`^(accounts|db|push|vapid|households/[A-Za-z0-9_-]+/db)\.json$`)
	photoFile  = regexp.MustCompile(`^(households/[A-Za-z0-9_-]+/)?assets/[a-f0-9]{32}\.[a-z]+$`)
)

type Backups struct {
	dir, data string
	Flush     func() error // writes what is only in memory

	mu     sync.Mutex
	failed bool
}

func New(dir, data string) *Backups { return &Backups{dir: dir, data: data} }

// files lists what under root matches, by slash-separated path.
func files(root string, want *regexp.Regexp) ([]string, error) {
	var out []string
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(root, p)
		if err == nil && d.Type().IsRegular() && want.MatchString(filepath.ToSlash(rel)) {
			out = append(out, filepath.ToSlash(rel))
		}
		return err
	})
	return out, err
}

func (b *Backups) path(label string) string { return filepath.Join(b.dir, "vesta-"+label+".tar.gz") }

// oldPath is where a backup from before 2.0 is, when the app was called Pino.
func (b *Backups) oldPath(label string) string { return filepath.Join(b.dir, "pino-"+label+".tar.gz") }

// write makes one archive: complete and read back before it gets its name.
func (b *Backups) write(label string) error {
	names, err := files(b.data, dataFile)
	if err != nil {
		return err
	}
	tmp := b.path(label) + ".tmp"
	// Unlink an interrupted attempt rather than truncating an existing inode.
	if exists, err := regularAt(b.dir, filepath.Base(tmp)); err != nil {
		return err
	} else if exists {
		if err := os.Remove(tmp); err != nil {
			return err
		}
	}
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_RDWR|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	defer os.Remove(tmp)
	defer f.Close()
	zw := gzip.NewWriter(f)
	tw := tar.NewWriter(zw)
	for _, name := range names {
		if err := addFile(tw, b.data, name); err != nil {
			return err
		}
	}
	if err := cmp.Or(tw.Close(), zw.Close(), f.Sync()); err != nil {
		return err
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return err
	}
	n := 0
	if err := eachFile(f, func(*tar.Header, io.Reader) error { n++; return nil }); err != nil {
		return fmt.Errorf("reading it back: %w", err)
	}
	if n != len(names) {
		return fmt.Errorf("reading it back: %d files of %d", n, len(names))
	}
	// The final name tells both nightly and BeforeUpdate to skip this backup.
	// Copy photos after capturing the JSON, but before publishing that name.
	if err := copyPhotos(b.data, filepath.Join(b.dir, "photos")); err != nil {
		return fmt.Errorf("photos: %w", err)
	}
	return os.Rename(tmp, b.path(label))
}

func addFile(tw *tar.Writer, root, name string) error {
	f, err := os.Open(filepath.Join(root, name)) // files are replaced whole, so this one stays as it is
	if err != nil {
		return err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return err
	}
	if err := tw.WriteHeader(&tar.Header{Name: name, Mode: int64(st.Mode().Perm()), Size: st.Size(), ModTime: st.ModTime()}); err != nil {
		return err
	}
	_, err = io.Copy(tw, f)
	return err
}

// eachFile reads an archive to its end, which also checks gzip's checksum.
func eachFile(r io.Reader, do func(*tar.Header, io.Reader) error) error {
	zr, err := gzip.NewReader(r)
	if err != nil {
		return err
	}
	tr := tar.NewReader(zr)
	for {
		h, err := tr.Next()
		if errors.Is(err, io.EOF) {
			_, err = io.Copy(io.Discard, zr)
			return err
		}
		if err != nil {
			return err
		}
		if err := do(h, tr); err != nil {
			return err
		}
		if _, err := io.Copy(io.Discard, tr); err != nil {
			return err
		}
	}
}

// copyPhotos copies the photos that to doesn't have yet.
func copyPhotos(from, to string) error {
	names, err := files(from, photoFile)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, name := range names {
		src, dst := filepath.Join(from, name), filepath.Join(to, name)
		exists, err := regularAt(to, name)
		if err != nil {
			return err
		}
		if exists {
			continue
		}
		if err := backupPhoto(src, dst); err != nil {
			return err
		}
	}
	return nil
}

// Safety copies can include large photos. Keep only a copy buffer in memory.
func backupPhoto(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	dir := filepath.Dir(dst)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".vesta-photo-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = io.Copy(f, in)
	if err == nil {
		err = f.Sync()
	}
	if err = errors.Join(err, f.Close()); err != nil {
		return err
	}
	if err := os.Rename(f.Name(), dst); err != nil {
		return err
	}
	return syncDir(dir)
}

// prune deletes archives older than backupDays, going by the date in their names.
func (b *Backups) prune(now time.Time) error {
	old := now.AddDate(0, 0, -backupDays).Format(time.DateOnly)
	entries, err := os.ReadDir(b.dir)
	for _, e := range entries {
		if m := backupName.FindStringSubmatch(e.Name()); m != nil && m[1] < old {
			err = cmp.Or(err, os.Remove(filepath.Join(b.dir, e.Name())))
		}
	}
	return err
}

// make is one whole backup.
func (b *Backups) make(label string, now time.Time) error {
	if b.Flush != nil {
		if err := b.Flush(); err != nil {
			return err
		}
	}
	if err := b.write(label); err != nil {
		return err
	}
	return b.prune(now)
}

// nightly makes the latest night's backup if it is missing.
func (b *Backups) nightly(now time.Time) error {
	day := now.Add(-backupHour * time.Hour).Format(time.DateOnly)
	if _, err := os.Stat(b.path(day)); err == nil {
		return nil
	}
	err := b.make(day, now)
	b.mu.Lock()
	b.failed = err != nil
	b.mu.Unlock()
	if err != nil {
		return err
	}
	log.Printf("backup: wrote %s", filepath.Base(b.path(day)))
	return nil
}

func (b *Backups) Run(ctx context.Context) {
	for {
		wait := time.Minute
		if err := b.nightly(time.Now()); err != nil {
			log.Println("backup failed, trying again in 10 minutes:", err)
			wait = 10 * time.Minute
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
	}
}

type Status struct {
	On     bool  `json:"on"`
	Last   int64 `json:"last"` // ms, 0 for never
	Failed bool  `json:"failed"`
	Days   int   `json:"days"`
}

// Status says when the last nightly backup was written.
func (b *Backups) Status() Status {
	if b == nil {
		return Status{}
	}
	out := Status{On: true, Days: backupDays}
	entries, _ := os.ReadDir(b.dir)
	for _, e := range entries {
		if m := backupName.FindStringSubmatch(e.Name()); m != nil && m[2] == "" {
			if st, err := e.Info(); err == nil {
				out.Last = max(out.Last, st.ModTime().UnixMilli())
			}
		}
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	out.Failed = b.failed
	return out
}

/* ---------- at start, before anything opens the data ---------- */

// BeforeUpdate backs up the data as the previous version left it.
func (b *Backups) BeforeUpdate(version string, now time.Time) error {
	if version == "" {
		return nil
	}
	if done, _ := filepath.Glob(b.path("*-before-" + version)); len(done) > 0 {
		return nil
	}
	if names, err := files(b.data, dataFile); err != nil || len(names) == 0 {
		return err // a new install has nothing to back up
	}
	return b.make(now.Format(time.DateOnly)+"-before-"+version, now)
}

func (b *Backups) labels() []string {
	var out []string
	entries, _ := os.ReadDir(b.dir)
	for _, e := range entries {
		if backupName.MatchString(e.Name()) {
			_, label, _ := strings.Cut(strings.TrimSuffix(e.Name(), ".tar.gz"), "-")
			out = append(out, label)
		}
	}
	slices.Sort(out)
	return out
}
