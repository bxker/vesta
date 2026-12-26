package backup

import (
	"os"
	"path/filepath"
	"testing"
)

func TestStageRestore(t *testing.T) {
	b := restoreFixture(t)
	dir := t.TempDir()
	f, err := os.Open(b.path(restoreLabel))
	mustOK(t, err)
	defer f.Close()
	plan, err := b.prepare(dir, restoreLabel, f)
	mustOK(t, err)
	if len(plan.Install) != 2 || len(plan.Remove) != 1 || plan.Remove[0] != "households/other/db.json" {
		t.Fatalf("wrong plan: %+v", plan)
	}
	wantFile(t, b.data, "db.json", `{"generation":"original"}`)
	wantFile(t, b.data, plan.Remove[0], "{}")
	if _, err := os.Stat(filepath.Join(b.data, restorePhoto)); !os.IsNotExist(err) {
		t.Fatal("photo published during staging")
	}
	for i, x := range plan.Install {
		if x.Digest == "" {
			t.Fatal("missing digest")
		}
		if x.Path == restorePhoto {
			wantFile(t, dir, stagedName(i), "image")
		}
	}
}
