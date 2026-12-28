package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestOldSettingsAreRefused(t *testing.T) {
	if err := oldSettings([]string{"PATH=/bin", "VESTA_HOSTS=vesta"}); err != nil {
		t.Error(err)
	}
	if err := oldSettings([]string{"PINO_BACKUP_DIR=/backups"}); err == nil || err.Error() != "PINO_BACKUP_DIR is now called VESTA_BACKUP_DIR: rename the setting" {
		t.Error(err)
	}
}

func TestStartupChecksRecoveryWhenBackupsDisabled(t *testing.T) {
	t.Setenv("VESTA_BACKUP_DIR", "")
	data := t.TempDir()
	if b, err := startupBackups(data); b != nil || err != nil {
		t.Fatal(b, err)
	}
	if err := os.Mkdir(filepath.Join(data, ".vesta-restore-pending"), 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := startupBackups(data); err == nil || !strings.Contains(err.Error(), "cannot finish restore") {
		t.Fatalf("expected recovery error, got %v", err)
	}
}
