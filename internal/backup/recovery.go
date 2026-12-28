package backup

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/bxker/vesta/internal/statefile"
)

const (
	staging = ".vesta-restore-stage"
	pending = ".vesta-restore-pending"
)

func syncDir(dir string) error {
	f, err := os.Open(dir)
	if err != nil {
		return err
	}
	defer f.Close()
	return f.Sync()
}

// The directory rename is the commit decision. Before it, no live file has
// changed. Afterwards the data volume holds everything required to finish.
func (b *Backups) publish(p restorePlan) error {
	dir := filepath.Join(b.data, staging)
	raw, err := json.Marshal(p)
	if err != nil {
		return err
	}
	sum := sha256.Sum256(raw)
	if err := statefile.WriteAtomic(filepath.Join(dir, "manifest"), append(sum[:], raw...), 0600); err != nil {
		return err
	}
	if err := syncDir(dir); err != nil {
		return err
	}
	if err := os.Rename(dir, filepath.Join(b.data, pending)); err != nil {
		return err
	}
	return syncDir(b.data)
}

func readPlan(dir string) (restorePlan, error) {
	var p restorePlan
	if _, err := regularAt(dir, "manifest"); err != nil {
		return p, err
	}
	raw, err := os.ReadFile(filepath.Join(dir, "manifest"))
	if err != nil {
		return p, err
	}
	if len(raw) <= sha256.Size {
		return p, errors.New("incomplete restore manifest")
	}
	sum := sha256.Sum256(raw[sha256.Size:])
	if !bytes.Equal(sum[:], raw[:sha256.Size]) {
		return p, errors.New("damaged restore manifest")
	}
	if err := json.Unmarshal(raw[sha256.Size:], &p); err != nil {
		return p, err
	}
	if !backupName.MatchString("vesta-"+p.Label+".tar.gz") || len(p.Install) == 0 || !dataFile.MatchString(p.Install[0].Path) {
		return p, errors.New("invalid restore manifest")
	}
	seen := map[string]bool{}
	for _, item := range p.Install {
		if seen[item.Path] || (!dataFile.MatchString(item.Path) && !photoFile.MatchString(item.Path)) {
			return p, fmt.Errorf("invalid restore destination %q", item.Path)
		}
		seen[item.Path] = true
	}
	for _, name := range p.Remove {
		if seen[name] || !dataFile.MatchString(name) {
			return p, fmt.Errorf("invalid restore removal %q", name)
		}
		seen[name] = true
	}
	return p, nil
}

// A missing staged file is safe only if its destination is already complete.
func (b *Backups) install(dir string, i int, item installation) error {
	present, err := regularAt(b.data, item.Path)
	if err != nil {
		return err
	}
	src, dst := filepath.Join(dir, stagedName(i)), filepath.Join(b.data, item.Path)
	staged, err := regularAt(dir, stagedName(i))
	if err != nil {
		return err
	}
	path := dst
	if staged {
		if present && photoFile.MatchString(item.Path) {
			return fmt.Errorf("photo appeared during restore: %s", dst)
		}
		path = src
	}
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	h := sha256.New()
	_, err = io.Copy(h, f)
	f.Close()
	if err != nil {
		return err
	}
	if fmt.Sprintf("%x", h.Sum(nil)) != item.Digest {
		return fmt.Errorf("restore contents changed: %s", path)
	}
	if staged {
		if err := os.MkdirAll(filepath.Dir(dst), 0755); err != nil {
			return err
		}
		if err := os.Rename(src, dst); err != nil {
			return err
		}
	}
	// Include newly created household and asset directories.
	for parent := filepath.Dir(dst); ; parent = filepath.Dir(parent) {
		if err := syncDir(parent); err != nil {
			return err
		}
		if parent == filepath.Clean(b.data) {
			return nil
		}
	}
}

func (b *Backups) recoverRestore() error {
	dir := filepath.Join(b.data, pending)
	info, err := os.Lstat(dir)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return fmt.Errorf("expected restore directory at %s", dir)
	}
	p, err := readPlan(dir)
	if err != nil {
		return err
	}
	for i, item := range p.Install {
		if err := b.install(dir, i, item); err != nil {
			return err
		}
	}
	for _, name := range p.Remove {
		exists, err := regularAt(b.data, name)
		if err != nil {
			return err
		}
		path := filepath.Join(b.data, name)
		if exists {
			if err := os.Remove(path); err != nil {
				return err
			}
		}
		if err := syncDir(filepath.Dir(path)); err != nil {
			return err
		}
	}
	// Create the marker inside the private directory, avoiding any stale
	// restored.txt.tmp in the data root.
	marker := filepath.Join(dir, "complete")
	if err := statefile.WriteAtomic(marker, []byte(p.Label), 0644); err != nil {
		return err
	}
	if err := os.Rename(marker, filepath.Join(b.data, "restored.txt")); err != nil {
		return err
	}
	if err := syncDir(b.data); err != nil {
		return err
	}
	// Never delete the manifest in place. Partial cleanup must not look pending.
	if err := os.Rename(dir, filepath.Join(b.data, staging)); err != nil {
		return err
	}
	if err := syncDir(b.data); err != nil {
		return err
	}
	return os.RemoveAll(filepath.Join(b.data, staging))
}
