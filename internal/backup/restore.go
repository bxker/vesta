package backup

import (
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// A restore must never prune its own source or replace a prior safety copy.
func (b *Backups) safetyCopy(now time.Time) error {
	if b.Flush != nil {
		if err := b.Flush(); err != nil {
			return err
		}
	}
	base := now.Format("2006-01-02-before-restore-150405")
	label := base
	for n := 1; ; n++ {
		// Both prefixes share the label namespace. A Vesta archive would
		// hide a Pino archive with the same label on every subsequent restore.
		_, current := os.Lstat(b.path(label))
		_, legacy := os.Lstat(b.oldPath(label))
		if errors.Is(current, fs.ErrNotExist) && errors.Is(legacy, fs.ErrNotExist) {
			break
		}
		if current != nil && !errors.Is(current, fs.ErrNotExist) {
			return current
		}
		if legacy != nil && !errors.Is(legacy, fs.ErrNotExist) {
			return legacy
		}
		label = base + "-" + strconv.Itoa(n)
	}
	if err := b.write(label); err != nil {
		return err
	}
	return syncDir(b.dir)
}

// A failed preparation or interrupted cleanup may leave only numbered payloads
// and manifest files. Never recursively delete an unrecognized data tree.
func clearStage(dir string) error {
	info, err := os.Lstat(dir)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return fmt.Errorf("unexpected staging path %s", dir)
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	for _, e := range entries {
		name := e.Name()
		_, err := strconv.ParseUint(name, 10, 64)
		if !e.Type().IsRegular() || (err != nil && name != "manifest" && name != "manifest.tmp") {
			return fmt.Errorf("unexpected file %q in %s", name, dir)
		}
	}
	return os.RemoveAll(dir)
}

func (b *Backups) finishRestore() error {
	if err := b.recoverRestore(); err != nil {
		return fmt.Errorf("cannot finish restore in %s: keep %s intact, check free space and permissions, then restart: %w", b.data, pending, err)
	}
	return nil
}

// Restore puts a backup back, once: restored.txt remembers which, so a restart with the same
// setting doesn't undo what changed since. The data being replaced is backed up first.
func (b *Backups) Restore(label string, now time.Time) error {
	// Never open stores or create a safety copy from an intermediate generation.
	if err := b.finishRestore(); err != nil {
		return err
	}
	dir := filepath.Join(b.data, staging)
	if err := clearStage(dir); err != nil {
		return err
	}
	if b.dir == "" {
		return nil
	}
	marker := filepath.Join(b.data, "restored.txt")
	exists, err := regularAt(b.data, "restored.txt")
	if err != nil {
		return err
	}
	if label == "" {
		if !exists {
			return nil
		}
		if err := os.Remove(marker); err != nil {
			return err
		}
		return syncDir(b.data)
	}
	if exists {
		done, err := os.ReadFile(marker)
		if err != nil {
			return err
		}
		if string(done) == label {
			return nil
		}
	}
	name := "vesta-" + label + ".tar.gz"
	if !backupName.MatchString(name) {
		return fmt.Errorf("%q is not a backup: use its name without vesta- and .tar.gz", label)
	}
	f, err := os.Open(b.path(label))
	if errors.Is(err, fs.ErrNotExist) {
		f, err = os.Open(b.oldPath(label))
	}
	if errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("there is no backup %s; there are: %s", label, strings.Join(b.labels(), ", "))
	}
	if err != nil {
		return err
	}
	defer f.Close()

	if err := os.Mkdir(dir, 0700); err != nil {
		return err
	}
	defer func() {
		if err := clearStage(dir); err != nil {
			log.Printf("restore cleanup: %v", err)
		}
	}()
	plan, err := b.prepare(dir, label, f)
	if err != nil {
		return fmt.Errorf("preparing %s: %w", name, err)
	}
	if err := b.safetyCopy(now); err != nil {
		return fmt.Errorf("backing up the current data first: %w", err)
	}
	if err := b.publish(plan); err != nil {
		return fmt.Errorf("publishing restore: %w", err)
	}
	if err := b.finishRestore(); err != nil {
		return err
	}
	log.Printf("restored %s", name)
	return nil
}
