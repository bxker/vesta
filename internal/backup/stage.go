package backup

import (
	"archive/tar"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// Staged payloads have numeric names. Only the manifest carries their final paths.
type installation struct{ Path, Digest string }
type restorePlan struct {
	Label   string
	Install []installation
	Remove  []string
}

func stagedName(i int) string { return strconv.Itoa(i) }

// regularAt checks each component below a trusted volume root. No other process
// writes here during startup. Both archive names and replay paths are allowlisted.
func regularAt(root, name string) (bool, error) {
	parts := strings.Split(name, "/")
	for i, part := range parts {
		root = filepath.Join(root, part)
		info, err := os.Lstat(root)
		if errors.Is(err, fs.ErrNotExist) {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		if i == len(parts)-1 {
			if !info.Mode().IsRegular() {
				return false, fmt.Errorf("expected regular file at %s", root)
			}
			return true, nil
		}
		if !info.IsDir() {
			return false, fmt.Errorf("expected directory at %s", root)
		}
	}
	return false, nil
}

func (p *restorePlan) stage(dir, name string, r io.Reader) error {
	path := filepath.Join(dir, stagedName(len(p.Install)))
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	h := sha256.New()
	_, err = io.Copy(io.MultiWriter(f, h), r)
	if err == nil {
		err = f.Sync()
	}
	if err = errors.Join(err, f.Close()); err != nil {
		return err
	}
	// Only one record is resident at a time. Encrypted fields stay opaque.
	if dataFile.MatchString(name) {
		raw, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		if !json.Valid(raw) {
			return fmt.Errorf("invalid JSON in %s", name)
		}
	}
	p.Install = append(p.Install, installation{name, fmt.Sprintf("%x", h.Sum(nil))})
	return nil
}

func (b *Backups) prepare(dir, label string, r io.Reader) (restorePlan, error) {
	p := restorePlan{Label: label}
	keep := make(map[string]bool)
	err := eachFile(r, func(h *tar.Header, src io.Reader) error {
		if h.Typeflag != tar.TypeReg || !dataFile.MatchString(h.Name) || keep[h.Name] {
			return fmt.Errorf("unexpected or duplicate record %q", h.Name)
		}
		if _, err := regularAt(b.data, h.Name); err != nil {
			return err
		}
		keep[h.Name] = true
		return p.stage(dir, h.Name, src)
	})
	if err != nil {
		return p, err
	}
	if len(keep) == 0 {
		return p, errors.New("archive has no records")
	}
	current, err := files(b.data, dataFile)
	if err != nil {
		return p, err
	}
	for _, name := range current {
		if !keep[name] {
			p.Remove = append(p.Remove, name)
		}
	}

	// The shared photo store is append-only. Do not duplicate existing assets.
	photos := filepath.Join(b.dir, "photos")
	names, err := files(photos, photoFile)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return p, err
	}
	for _, name := range names {
		exists, err := regularAt(b.data, name)
		if err != nil {
			return p, err
		}
		if exists {
			continue
		}
		f, err := os.Open(filepath.Join(photos, name))
		if err != nil {
			return p, err
		}
		err = p.stage(dir, name, f)
		if err = errors.Join(err, f.Close()); err != nil {
			return p, err
		}
	}
	return p, nil
}
