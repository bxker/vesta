package backup

import (
	"os"
	"path/filepath"
	"testing"
)

func TestReplayMovedRecord(t *testing.T) {
	for _, damaged := range []bool{false, true} {
		b := restoreFixture(t)
		dir := filepath.Join(b.data, staging)
		mustOK(t, os.Mkdir(dir, 0700))
		f, err := os.Open(b.path(restoreLabel))
		mustOK(t, err)
		p, err := b.prepare(dir, restoreLabel, f)
		f.Close()
		mustOK(t, err)
		mustOK(t, b.publish(p))
		pendingDir := filepath.Join(b.data, pending)
		mustOK(t, os.Rename(filepath.Join(pendingDir, stagedName(0)), filepath.Join(b.data, "db.json")))
		if damaged {
			putFile(t, b.data, "db.json", "{}")
			if err := b.recoverRestore(); err == nil {
				t.Fatal("accepted missing payload with different destination")
			}
			continue
		}
		mustOK(t, b.recoverRestore())
		mustOK(t, b.recoverRestore())
		wantFile(t, b.data, restorePhoto, "image")
		wantFile(t, b.data, "restored.txt", restoreLabel)
		if _, err := os.Stat(filepath.Join(b.data, "households/other/db.json")); !os.IsNotExist(err) {
			t.Fatal("obsolete record survived")
		}
	}
}
