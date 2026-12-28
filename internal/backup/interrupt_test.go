package backup

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
)

const safetyLabel = "2027-01-06-before-restore-120000"

func TestSafetyPreservesPinoLabel(t *testing.T) {
	b := restoreFixture(t)
	mustOK(t, os.Rename(b.path(restoreLabel), b.oldPath(safetyLabel)))
	mustOK(t, b.Restore(safetyLabel, restoreTime))
	mustOK(t, b.Restore("", restoreTime))
	mustOK(t, b.Restore(safetyLabel, restoreTime))
	wantFile(t, b.data, "db.json", `{"generation":"target"}`)
}

// Recreate the persistent state at each boundary without relying on timing or
// deferred cleanup. The restarted process has no access to the source volume.
func TestInterruptedRestore(t *testing.T) {
	for _, step := range []string{"staging", "safety", "published", "record", "photo", "removal", "marker-temp", "marker", "cleanup"} {
		t.Run(step, func(t *testing.T) {
			b := restoreFixture(t)
			putFile(t, b.data, "keep.me", "unrelated")
			dir := filepath.Join(b.data, staging)
			mustOK(t, os.Mkdir(dir, 0700))
			f, err := os.Open(b.path(restoreLabel))
			mustOK(t, err)
			p, err := b.prepare(dir, restoreLabel, f)
			f.Close()
			mustOK(t, err)
			if step == "staging" {
				putFile(t, dir, "1", "partial photo")
			} else {
				mustOK(t, b.safetyCopy(restoreTime))
			}
			if step != "staging" && step != "safety" {
				mustOK(t, b.publish(p))
				dir = filepath.Join(b.data, pending)
				if step != "published" {
					mustOK(t, b.install(dir, 0, p.Install[0]))
					if step != "record" {
						mustOK(t, b.install(dir, 1, p.Install[1]))
						if step != "photo" {
							mustOK(t, os.Remove(filepath.Join(b.data, p.Remove[0])))
						}
					}
				}
				switch step {
				case "marker-temp":
					putFile(t, dir, "complete.tmp", "partial")
				case "marker", "cleanup":
					putFile(t, b.data, "restored.txt", restoreLabel)
					if step == "cleanup" {
						mustOK(t, os.Rename(dir, filepath.Join(b.data, staging)))
					}
				}
			}
			offline := New("", b.data)
			mustOK(t, offline.Restore("", restoreTime))
			wantFile(t, b.data, "keep.me", "unrelated")
			if step == "staging" || step == "safety" {
				wantFile(t, b.data, "db.json", `{"generation":"original"}`)
				wantFile(t, b.data, "households/other/db.json", "{}")
				return
			}
			wantFile(t, b.data, "db.json", `{"generation":"target"}`)
			wantFile(t, b.data, restorePhoto, "image")
			wantFile(t, b.data, "restored.txt", restoreLabel)
			if _, err := os.Stat(filepath.Join(b.data, p.Remove[0])); !errors.Is(err, fs.ErrNotExist) {
				t.Fatal("obsolete record survived")
			}
			putFile(t, b.data, "db.json", `{"later":true}`)
			mustOK(t, New(b.dir, b.data).Restore(restoreLabel, restoreTime))
			wantFile(t, b.data, "db.json", `{"later":true}`)
			mustOK(t, b.Restore(safetyLabel, restoreTime))
			wantFile(t, b.data, "db.json", `{"generation":"original"}`)
			wantFile(t, b.data, "households/other/db.json", "{}")
		})
	}
}

func TestRetryRecovery(t *testing.T) {
	b := restoreFixture(t)
	dir := filepath.Join(b.data, staging)
	mustOK(t, os.Mkdir(dir, 0700))
	f, err := os.Open(b.path(restoreLabel))
	mustOK(t, err)
	p, err := b.prepare(dir, restoreLabel, f)
	f.Close()
	mustOK(t, err)
	mustOK(t, b.safetyCopy(restoreTime))
	mustOK(t, b.publish(p))
	// Block first the photo and then the completion marker, across two restarts.
	for _, name := range []string{restorePhoto, "restored.txt"} {
		path := filepath.Join(b.data, name)
		mustOK(t, os.Mkdir(path, 0700))
		if err := New(b.dir, b.data).Restore(safetyLabel, restoreTime); err == nil {
			t.Fatal("served partial restore")
		}
		mustOK(t, os.Remove(path))
		if len(b.labels()) != 2 {
			t.Fatal("backed up intermediate generation")
		}
	}
	mustOK(t, New(b.dir, b.data).Restore(safetyLabel, restoreTime))
	wantFile(t, b.data, "db.json", `{"generation":"original"}`)
	wantFile(t, b.data, "restored.txt", safetyLabel)
}

func TestPrepareFailure(t *testing.T) {
	b := restoreFixture(t)
	b.Flush = func() error { return syscall.ENOSPC }
	if err := b.Restore(restoreLabel, restoreTime); !errors.Is(err, syscall.ENOSPC) {
		t.Fatal(err)
	}
	wantFile(t, b.data, "db.json", `{"generation":"original"}`)
	if len(b.labels()) != 1 {
		t.Fatal("published failed safety backup")
	}
}

func TestManySealedRecords(t *testing.T) {
	b := New(t.TempDir(), t.TempDir())
	body := `{"sealed":"` + strings.Repeat("x", 256<<10) + `"}`
	for i := range 64 {
		putFile(t, b.data, fmt.Sprintf("households/h%d/db.json", i), body)
	}
	putFile(t, b.data, "accounts.json", "{}")
	putFile(t, b.data, "push.json", "{}")
	putFile(t, b.data, "households/h0/"+restorePhoto, "\x00\xff")
	mustOK(t, b.write(restoreLabel))
	mustOK(t, os.Rename(b.path(restoreLabel), b.oldPath(restoreLabel)))
	b.data = t.TempDir()
	mustOK(t, b.Restore(restoreLabel, restoreTime))
	for i := range 64 {
		wantFile(t, b.data, fmt.Sprintf("households/h%d/db.json", i), body)
	}
	wantFile(t, b.data, "households/h0/"+restorePhoto, "\x00\xff")
	wantFile(t, b.data, "accounts.json", "{}")
	wantFile(t, b.data, "push.json", "{}")
}

type fullDisk struct{}

func (fullDisk) Read([]byte) (int, error) { return 0, syscall.ENOSPC }

func TestStageInterruptedWrite(t *testing.T) {
	b := restoreFixture(t)
	dir := filepath.Join(b.data, staging)
	mustOK(t, os.Mkdir(dir, 0700))
	var p restorePlan
	src := io.MultiReader(strings.NewReader("partial"), fullDisk{})
	if err := p.stage(dir, "db.json", src); !errors.Is(err, syscall.ENOSPC) {
		t.Fatal(err)
	}
	if len(p.Install) != 0 {
		t.Fatal("included a partial record")
	}
	mustOK(t, New("", b.data).Restore("", restoreTime))
	wantFile(t, b.data, "db.json", `{"generation":"original"}`)
	if _, err := os.Stat(dir); !errors.Is(err, fs.ErrNotExist) {
		t.Fatal("incomplete preparation still present")
	}
}
