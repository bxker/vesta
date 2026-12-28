package backup

import (
	"archive/tar"
	"compress/gzip"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const restoreLabel = "2027-01-04"
const restorePhoto = "assets/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg"

var restoreTime = time.Date(2027, 1, 6, 12, 0, 0, 0, time.UTC)

func mustOK(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func putFile(t *testing.T, dir, name, body string) {
	t.Helper()
	p := filepath.Join(dir, name)
	mustOK(t, os.MkdirAll(filepath.Dir(p), 0700))
	mustOK(t, os.WriteFile(p, []byte(body), 0600))
}

func wantFile(t *testing.T, dir, name, body string) {
	t.Helper()
	got, err := os.ReadFile(filepath.Join(dir, name))
	mustOK(t, err)
	if string(got) != body {
		t.Errorf("%s: got %q, want %q", name, got, body)
	}
}

func restoreFixture(t *testing.T) *Backups {
	t.Helper()
	b := New(t.TempDir(), t.TempDir())
	putFile(t, b.data, "db.json", `{"generation":"target"}`)
	putFile(t, b.data, restorePhoto, "image")
	mustOK(t, b.write(restoreLabel))
	mustOK(t, os.Remove(filepath.Join(b.data, restorePhoto)))
	putFile(t, b.data, "db.json", `{"generation":"original"}`)
	putFile(t, b.data, "households/other/db.json", "{}")
	return b
}

func TestRestoreBlockedPhoto(t *testing.T) {
	b := restoreFixture(t)
	mustOK(t, os.Mkdir(filepath.Join(b.data, restorePhoto), 0700))
	if err := b.Restore(restoreLabel, restoreTime); err == nil {
		t.Fatal("accepted blocked photo")
	}
	wantFile(t, b.data, "db.json", `{"generation":"original"}`)
	wantFile(t, b.data, "households/other/db.json", "{}")
	if _, err := os.Stat(filepath.Join(b.data, "restored.txt")); !os.IsNotExist(err) {
		t.Fatal("recorded success")
	}
}

func TestRestoreInvalidRecords(t *testing.T) {
	for _, tc := range []struct {
		name    string
		entries []string
		body    string
	}{
		{"duplicate", []string{"db.json", "db.json"}, "{}"},
		{"bad-json", []string{"db.json"}, "{"},
		{"outside", []string{"../db.json"}, "{}"},
		{"empty", nil, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			b := restoreFixture(t)
			f, err := os.Create(b.path(restoreLabel))
			mustOK(t, err)
			z := gzip.NewWriter(f)
			w := tar.NewWriter(z)
			for _, path := range tc.entries {
				mustOK(t, w.WriteHeader(&tar.Header{Name: path, Mode: 0600, Size: int64(len(tc.body))}))
				_, err = w.Write([]byte(tc.body))
				mustOK(t, err)
			}
			mustOK(t, w.Close())
			mustOK(t, z.Close())
			mustOK(t, f.Close())
			if err := b.Restore(restoreLabel, restoreTime); err == nil {
				t.Fatal("accepted invalid archive")
			}
			wantFile(t, b.data, "db.json", `{"generation":"original"}`)
		})
	}
}

func TestRestoreConfinesPhotos(t *testing.T) {
	b := restoreFixture(t)
	outside := t.TempDir()
	mustOK(t, os.Remove(filepath.Join(b.data, "assets")))
	mustOK(t, os.Symlink(outside, filepath.Join(b.data, "assets")))
	if err := b.Restore(restoreLabel, restoreTime); err == nil {
		t.Error("accepted redirected destination")
	}
	if _, err := os.Stat(filepath.Join(outside, strings.TrimPrefix(restorePhoto, "assets/"))); !os.IsNotExist(err) {
		t.Fatal("wrote outside data directory")
	}
}

func TestSafetyCopiesSameSecond(t *testing.T) {
	b := restoreFixture(t)
	mustOK(t, b.Restore(restoreLabel, restoreTime))
	mustOK(t, b.Restore("", restoreTime))
	putFile(t, b.data, "db.json", `{"changed":true}`)
	mustOK(t, b.Restore(restoreLabel, restoreTime))
	if len(b.labels()) != 3 {
		t.Fatalf("safety archive overwritten: %v", b.labels())
	}
	mustOK(t, b.Restore("2027-01-06-before-restore-120000", restoreTime))
	wantFile(t, b.data, "db.json", `{"generation":"original"}`)
}
