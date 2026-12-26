// Command vesta is Vesta's server: the app's files, a JSON document store, live updates over
// Server-Sent Events, photo uploads and web push. Standard library only.
//
// Everyone signs in, and sees only the households they belong to (internal/account). Since any web
// page a household member opens could send requests here, the server also accepts only Host
// names it was given (or IP addresses), against DNS rebinding, and writes only with the
// X-Vesta header, which a cross-site page can't send without a CORS preflight that this
// server never approves.
package main

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
	_ "time/tzdata" // the image has no zone files, and reminders need TZ

	"github.com/bxker/vesta/internal/account"
	"github.com/bxker/vesta/internal/backup"
	"github.com/bxker/vesta/internal/household"
	"github.com/bxker/vesta/internal/oidc"
	"github.com/bxker/vesta/internal/push"
	"github.com/bxker/vesta/internal/server"
	"github.com/bxker/vesta/web"
)

// version is set when a release is built.
var version string

func env(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}

func main() {
	log.SetFlags(0)
	log.SetOutput(os.Stdout)
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

// oldSettings refuses names from before 2.0. Ignoring one could mean running without backups.
func oldSettings(environ []string) error {
	for _, kv := range environ {
		if name, _, _ := strings.Cut(kv, "="); strings.HasPrefix(name, "PINO_") {
			return fmt.Errorf("%s is now called VESTA_%s: rename the setting", name, strings.TrimPrefix(name, "PINO_"))
		}
	}
	return nil
}

func run() error {
	if err := oldSettings(os.Environ()); err != nil {
		return err
	}
	// APP_DIR serves the app from disk instead, for working on it without rebuilding.
	app := web.App()
	if dir := os.Getenv("APP_DIR"); dir != "" {
		app = os.DirFS(dir)
	}
	// Go falls back to UTC for a zone it doesn't know, which would shift every reminder.
	if tz := os.Getenv("TZ"); tz != "" {
		if _, err := time.LoadLocation(tz); err != nil {
			return err
		}
	}
	provider, err := oidc.New(oidc.Config{
		Issuer: os.Getenv("VESTA_OIDC_ISSUER"), ID: os.Getenv("VESTA_OIDC_CLIENT_ID"), Secret: os.Getenv("VESTA_OIDC_CLIENT_SECRET"),
		Name: env("VESTA_OIDC_NAME", "single sign-on"),
	})
	if err != nil {
		return err
	}
	dataDir := env("DATA_DIR", "/data")
	bk, err := startupBackups(dataDir)
	if err != nil {
		return err
	}
	accounts, err := account.Open(dataDir)
	if err != nil {
		return err
	}
	homes, err := household.Open(dataDir, accounts)
	if err != nil {
		return err
	}
	push, err := push.Open(dataDir, env("VESTA_PUSH_SUBJECT", "https://github.com/bxker/vesta"), homes)
	if err != nil {
		return err
	}
	srv := server.New(app, homes, push, strings.Split(os.Getenv("VESTA_HOSTS"), ","))

	srv.Backups, srv.Provider = bk, provider

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer stop()
	ln, err := net.Listen("tcp", ":"+env("PORT", "8080"))
	if err != nil {
		return err
	}
	// No WriteTimeout: live update streams stay open.
	hs := &http.Server{Handler: srv, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 2 * time.Minute, BaseContext: func(net.Listener) context.Context { return ctx }}
	go push.Run(ctx)
	if bk != nil {
		bk.Flush = func() error { return errors.Join(accounts.Flush(), homes.Flush(), push.Flush()) }
		go bk.Run(ctx)
	}
	failed := make(chan error, 1)
	go func() { failed <- hs.Serve(ln) }()
	log.Printf("Vesta %s on %s", cmp.Or(version, "(development)"), ln.Addr())
	if code := accounts.SetupCode(); code != "" {
		log.Printf("No accounts yet. Open Vesta and enter this setup code: %s", code)
	}

	select {
	case err = <-failed:
	case <-ctx.Done():
		// Finish requests first, so a write that got an answer is always in the file.
		sctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if hs.Shutdown(sctx) != nil {
			hs.Close()
		}
		err = nil
	}
	if e := push.Flush(); e != nil {
		log.Println("push state not saved:", e)
	}
	return errors.Join(err, accounts.Flush(), homes.Flush())
}

// Recovery depends only on the data volume, even if backup settings changed.
func startupBackups(dataDir string) (*backup.Backups, error) {
	dir := os.Getenv("VESTA_BACKUP_DIR")
	bk := backup.New(dir, dataDir)
	if err := bk.Restore(os.Getenv("VESTA_RESTORE"), time.Now()); err != nil {
		return nil, fmt.Errorf("restore: %w", err)
	}
	if dir == "" {
		return nil, nil
	}
	// Not a reason to stay down: the nightly one tries again, and shows if it fails too.
	if err := bk.BeforeUpdate(version, time.Now()); err != nil {
		log.Println("backup before the update failed:", err)
	}
	return bk, nil
}
