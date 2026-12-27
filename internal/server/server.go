// Package server answers requests: the app's files, documents, live updates, photos,
// notifications and signing in.
package server

import (
	"bytes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"net/netip"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/bxker/vesta/internal/account"
	"github.com/bxker/vesta/internal/backup"
	"github.com/bxker/vesta/internal/household"
	"github.com/bxker/vesta/internal/oidc"
	"github.com/bxker/vesta/internal/push"
	"github.com/bxker/vesta/internal/statefile"
	"github.com/bxker/vesta/internal/store"
)

const maxAsset = 15 << 20

var (
	imageExt   = map[string]string{"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif"}
	withSealed = map[string]string{"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif", "application/octet-stream": sealedExt}
	staticType = map[string]string{".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json"}
	blobID     = regexp.MustCompile(`^[a-f0-9]{32}$`)
	appScripts = regexp.MustCompile(`<script src="[a-z0-9]+\.js"></script>\n`)
	tailnet    = regexp.MustCompile(`^([a-z0-9-]+)\.[a-z0-9-]+\.ts\.net$`)
)

// The weather on Today comes from Open-Meteo, asked by the device itself, so the server never
// learns where anyone is (web/app/views1.js).
const csp = "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' https://api.open-meteo.com https://geocoding-api.open-meteo.com; frame-ancestors 'none'"

// Server answers every request.
type Server struct {
	app      fs.FS
	homes    *household.Homes
	accounts *account.Accounts
	push     *push.Service
	hosts    map[string]bool
	Backups  *backup.Backups // nil when off
	Provider *oidc.Provider  // nil when off
	flowKey  cipher.AEAD
}

func New(app fs.FS, hs *household.Homes, p *push.Service, hosts []string) *Server {
	s := &Server{app: app, homes: hs, accounts: hs.Accounts, push: p, hosts: map[string]bool{"localhost": true}, flowKey: newFlowKey()}
	for _, h := range hosts {
		if h = strings.ToLower(strings.TrimSpace(h)); h != "" {
			s.hosts[h] = true
		}
	}
	return s
}

// hostOK: names the app is served under, <name>.<tailnet>.ts.net, and IP literals.
// A rebinding attack always arrives with its own name.
func (s *Server) hostOK(host string) bool {
	host = strings.ToLower(host)
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	host = strings.TrimSuffix(strings.TrimPrefix(host, "["), "]")
	if s.hosts[host] {
		return true
	}
	if _, err := netip.ParseAddr(host); err == nil {
		return true
	}
	m := tailnet.FindStringSubmatch(host)
	return m != nil && s.hosts[m[1]]
}

type apiError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

func reply(w http.ResponseWriter, code int, contentType string, body []byte) {
	h := w.Header()
	h.Set("Content-Type", contentType)
	h.Set("Cache-Control", "no-store")
	h.Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(code)
	w.Write(body)
}

func text(w http.ResponseWriter, code int, body string) { reply(w, code, "text/plain", []byte(body)) }

func sendJSON(w http.ResponseWriter, code int, v any) {
	b, err := statefile.Marshal(v)
	if err != nil {
		code, b = 500, []byte(`{"code":"unavailable","message":"could not encode the answer"}`)
	}
	reply(w, code, "application/json", b)
}

func refuse(w http.ResponseWriter, code int, kind, message string) {
	sendJSON(w, code, apiError{kind, message})
}

func contentType(r *http.Request) string {
	t, _, _ := strings.Cut(r.Header.Get("Content-Type"), ";")
	return strings.ToLower(strings.TrimSpace(t))
}

// body reads up to limit bytes; on failure it has already answered.
func body(w http.ResponseWriter, r *http.Request, limit int64) ([]byte, bool) {
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
	if err == nil {
		return b, true
	}
	var tooBig *http.MaxBytesError
	if errors.As(err, &tooBig) {
		refuse(w, 413, "invalid_argument", "too large")
	} else {
		refuse(w, 400, "unavailable", "could not read the request")
	}
	return nil, false
}

func jsonBody(w http.ResponseWriter, r *http.Request, limit int64) ([]byte, bool) {
	if contentType(r) != "application/json" {
		refuse(w, 415, "invalid_argument", "body must be application/json")
		return nil, false
	}
	return body(w, r, limit)
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Path
	if p == "/healthz" {
		text(w, 200, "ok")
		return
	}
	// Every request but probes, with its source address (shows which path traffic arrives by).
	addr, _, _ := net.SplitHostPort(r.RemoteAddr)
	asked := r.RequestURI
	if p == callbackPath {
		asked = p // the rest is a sign-in code
	}
	log.Printf("%s %s %s %q %q", time.Now().UTC().Format("2006-01-02T15:04:05.000Z"), addr, r.Method, r.Host, asked)
	if !s.hostOK(r.Host) {
		log.Printf("refused Host %q", r.Host)
		text(w, 421, "Unknown host")
		return
	}
	reading := r.Method == http.MethodGet || r.Method == http.MethodHead
	if !reading && r.Header.Get("X-Vesta") != "1" {
		refuse(w, 403, "permission_denied", "missing X-Vesta header")
		return
	}
	switch {
	case strings.HasPrefix(p, "/api/auth/"):
		s.auth(w, r, strings.TrimPrefix(p, "/api/auth/"))
	case strings.HasPrefix(p, "/api/h/"):
		if me, ok := s.signedIn(w, r); ok {
			hid, route, _ := strings.Cut(strings.TrimPrefix(p, "/api/h/"), "/")
			s.household(w, r, me, hid, route)
		}
	case strings.HasPrefix(p, "/api/push/"):
		if me, ok := s.signedIn(w, r); ok {
			s.pushRoute(w, r, me, strings.TrimPrefix(p, "/api/push/"))
		}
	case p == "/api/backup" && r.Method == http.MethodGet:
		if _, ok := s.signedIn(w, r); ok {
			sendJSON(w, 200, s.Backups.Status())
		}
	case strings.HasPrefix(p, "/api/"):
		// Also what a page from before accounts asks for: it needs a reload.
		refuse(w, 401, "sign_in", "Reload Vesta and sign in.")
	case strings.HasPrefix(p, "/_blob/") && r.Method == http.MethodGet:
		if me, ok := s.signedIn(w, r); ok {
			s.blob(w, me, strings.TrimPrefix(p, "/_blob/"))
		}
	case !reading:
		text(w, 405, "Method not allowed")
	default:
		s.static(w, strings.TrimPrefix(p, "/"))
	}
}

// household serves one household's data, to its members only.
func (s *Server) household(w http.ResponseWriter, r *http.Request, me account.Session, hid, route string) {
	h, ok := s.accounts.Household(me.Account, hid)
	if !ok {
		fail(w, account.ErrDenied)
		return
	}
	hm, err := s.homes.Get(h)
	if err != nil {
		fail(w, err)
		return
	}
	switch {
	case route == "all" && r.Method == http.MethodGet:
		sendJSON(w, 200, map[string]any{"docs": hm.All()})
	case route == "events" && r.Method == http.MethodGet:
		s.events(w, r, hm, func() bool { return s.accounts.Alive(me, hid) })
	case route == "doc" && h.Encrypted:
		refuse(w, 403, "encrypted", "This household is encrypted: the server takes only sealed documents. Reload Vesta.")
	case route == "doc":
		s.document(w, r, me, h, hm)
	case route == "sealed" && r.Method == http.MethodPut:
		s.sealed(w, r, h, hm)
	case route == "assets" && r.Method == http.MethodPost && h.Encrypted:
		s.uploadSealed(w, r, hm)
	case route == "assets" && r.Method == http.MethodPost:
		s.upload(w, r, hm)
	case route == "notify" && r.Method == http.MethodPost:
		var in struct{ ID, Text string }
		if raw, ok := jsonBody(w, r, 8192); !ok {
			return
		} else if json.Unmarshal(raw, &in) != nil {
			refuse(w, 400, "invalid_argument", "not JSON")
			return
		}
		if err := s.push.Notify(h, me.Account, in.ID, in.Text); err != nil {
			code, why := push.NotifyError(err)
			refuse(w, code, why, err.Error())
			return
		}
		sendJSON(w, 200, map[string]bool{"ok": true})
	case route == "notices" && r.Method == http.MethodGet:
		sendJSON(w, 200, s.push.PreparedStatus(h.ID))
	case route == "notices" && r.Method == http.MethodPut:
		raw, ok := jsonBody(w, r, push.NoticesLimit)
		if !ok {
			return
		}
		if err := s.push.Prepare(h.ID, me.Account, raw); err != nil {
			refuse(w, 400, "invalid_argument", err.Error())
			return
		}
		sendJSON(w, 200, map[string]bool{"ok": true})
	default:
		s.membership(w, r, me, hid, route)
	}
}

func (s *Server) document(w http.ResponseWriter, r *http.Request, me account.Session, h account.Household, hm *household.Home) {
	dp := r.URL.Query().Get("path")
	if !store.ValidPath(dp) {
		refuse(w, 400, "invalid_argument", "bad document path")
		return
	}
	switch r.Method {
	case http.MethodPut:
		raw, ok := jsonBody(w, r, store.MaxDoc+1024)
		if !ok {
			return
		}
		data, err := store.Object(raw)
		if err != nil {
			refuse(w, 400, "invalid_argument", err.Error())
			return
		}
		if len(data) > store.MaxDoc {
			refuse(w, 400, "invalid_argument", "document over 256 KiB")
			return
		}
		before, t, err := hm.Put(dp, data)
		if err != nil {
			refuse(w, 507, "quota_exceeded", err.Error())
			return
		}
		if strings.HasPrefix(dp, "log/") {
			s.push.OnLog(h, me.Account, data, before)
		}
		sendJSON(w, 200, map[string]any{"ok": true, "t": t})
	case http.MethodDelete:
		hm.Remove(dp)
		sendJSON(w, 200, map[string]bool{"ok": true})
	default:
		refuse(w, 405, "invalid_argument", "method")
	}
}

// events streams a household's changes for as long as allowed says so: it is asked before
// every message, so signing a device out or removing a member takes effect at once.
func (s *Server) events(w http.ResponseWriter, r *http.Request, hm *household.Home, allowed func() bool) {
	rc := http.NewResponseController(w)
	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-store")
	h.Set("X-Accel-Buffering", "no")
	updates, stop := hm.Subscribe()
	defer stop()
	ping := time.NewTicker(25 * time.Second)
	defer ping.Stop()
	msg := []byte("retry: 3000\n\n")
	for {
		// A phone that vanished mid-write must not hold this open forever.
		rc.SetWriteDeadline(time.Now().Add(30 * time.Second))
		if _, err := w.Write(msg); err != nil {
			return
		}
		if rc.Flush() != nil {
			return
		}
		select {
		case <-r.Context().Done():
			return
		case <-ping.C:
			msg = []byte(": ping\n\n")
		case m, ok := <-updates:
			if !ok {
				return
			}
			msg = fmt.Appendf(nil, "data: %s\n\n", m)
		}
		if !allowed() {
			return
		}
	}
}

func (s *Server) pushRoute(w http.ResponseWriter, r *http.Request, me account.Session, route string) {
	if route == "key" && r.Method == http.MethodGet {
		sendJSON(w, 200, map[string]string{"key": s.push.PublicKey})
		return
	}
	if r.Method != http.MethodPost {
		refuse(w, 405, "invalid_argument", "method")
		return
	}
	raw, ok := jsonBody(w, r, 8192)
	if !ok {
		return
	}
	var in struct {
		Endpoint     string             `json:"endpoint"`
		Later        bool               `json:"later"` // test: wait a little first
		Subscription *push.Subscription `json:"subscription"`
		Prefs        *struct {
			Reminders *bool `json:"reminders"`
			Changes   *bool `json:"changes"`
		} `json:"prefs"`
	}
	if json.Unmarshal(raw, &in) != nil {
		refuse(w, 400, "invalid_argument", "not JSON")
		return
	}
	if in.Endpoint == "" && in.Subscription != nil {
		in.Endpoint = in.Subscription.Endpoint
	}
	// An endpoint is known only to its own browser, but one person's device can be signed in
	// as someone else later: until it subscribes again, it isn't theirs.
	d, known := s.push.Find(in.Endpoint)
	mine := known && d.Account == me.Account && d.Session == me.ID
	switch route {
	case "subscribe":
		pr := push.Prefs{Reminders: true, Changes: true}
		if in.Prefs != nil {
			pr.Reminders = in.Prefs.Reminders == nil || *in.Prefs.Reminders
			pr.Changes = in.Prefs.Changes == nil || *in.Prefs.Changes
		}
		if in.Subscription == nil || !s.push.Subscribe(*in.Subscription, me, pr) {
			refuse(w, 400, "invalid_argument", "not a push subscription this server can use")
			return
		}
		sendJSON(w, 200, map[string]any{"ok": true, "prefs": pr})
	case "unsubscribe":
		if known {
			s.push.Unsubscribe(in.Endpoint)
		}
		sendJSON(w, 200, map[string]bool{"ok": true})
	case "status":
		out := map[string]any{"subscribed": mine}
		if known {
			out["prefs"] = d.Prefs
		}
		sendJSON(w, 200, out)
	case "test":
		if !mine {
			refuse(w, 404, "not_found", "notifications are off on this device")
			return
		}
		if in.Later {
			s.push.TestLater(d)
			sendJSON(w, 202, map[string]bool{"ok": true})
			return
		}
		res := s.push.Test(r.Context(), d)
		code := 200
		if res.Status < 200 || res.Status >= 300 {
			code = 502
		}
		sendJSON(w, code, res)
	default:
		refuse(w, 404, "not_found", "no such push route")
	}
}

func (s *Server) upload(w http.ResponseWriter, r *http.Request, hm *household.Home) {
	ct := contentType(r)
	ext, ok := imageExt[ct]
	if !ok {
		refuse(w, 415, "unsupported_type", "Only JPEG, PNG, WebP or GIF photos")
		return
	}
	b, ok := body(w, r, maxAsset)
	if !ok {
		return
	}
	if len(b) == 0 {
		refuse(w, 400, "invalid_request", "empty")
		return
	}
	var rnd [16]byte
	rand.Read(rnd[:])
	id := hex.EncodeToString(rnd[:])
	err := os.MkdirAll(hm.Assets, 0o755)
	if err == nil {
		err = statefile.WriteAtomic(filepath.Join(hm.Assets, id+ext), b, 0o644)
	}
	if err != nil {
		log.Println("photo not saved:", err)
		refuse(w, 500, "unavailable", "could not save the photo")
		return
	}
	sendJSON(w, 200, map[string]any{"id": id, "url": "/_blob/" + id, "sizeBytes": len(b), "contentType": ct})
}

/* ---------- encrypted households ---------- */

var (
	sealedName = regexp.MustCompile(`^[A-Za-z0-9_-]{22}$`)
	sealedText = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)
)

// A document sealed at least as big as the largest readable one, after padding (vault.js).
const sealedMost = store.MaxDoc*3/2 + 4096

type versionError struct{ now int }

func (versionError) Error() string { return "version" }

// sealed keeps a document the server can't read, under its name (a keyed hash of its path).
// Each write must be the next version of it, so an old copy can't be put back, and two devices
// writing at once find out.
func (s *Server) sealed(w http.ResponseWriter, r *http.Request, h account.Household, hm *household.Home) {
	if !h.Encrypted {
		refuse(w, 409, "not_encrypted", "This household isn't encrypted.")
		return
	}
	name := r.URL.Query().Get("name")
	raw, ok := jsonBody(w, r, sealedMost+1024)
	if !ok {
		return
	}
	var in struct {
		Version int    `json:"version"`
		Text    string `json:"text"`
	}
	if !sealedName.MatchString(name) || json.Unmarshal(raw, &in) != nil || in.Version < 1 || len(in.Text) > sealedMost || !sealedText.MatchString(in.Text) {
		refuse(w, 400, "invalid_argument", "not a sealed document")
		return
	}
	data, _ := json.Marshal(struct {
		V    int    `json:"v"`
		Text string `json:"text"`
	}{in.Version, in.Text})
	_, t, err := hm.PutIf("sealed/"+name, data, func(old json.RawMessage) error {
		var was struct{ V int }
		if old != nil {
			_ = json.Unmarshal(old, &was)
		}
		if in.Version != was.V+1 {
			return versionError{was.V}
		}
		return nil
	})
	var ve versionError
	switch {
	case errors.As(err, &ve):
		sendJSON(w, 409, map[string]any{"code": "version", "message": "Someone changed this first.", "version": ve.now})
	case err != nil:
		refuse(w, 507, "quota_exceeded", err.Error())
	default:
		sendJSON(w, 200, map[string]any{"ok": true, "t": t})
	}
}

// uploadSealed keeps a photo the server can't read. The device picks its id, which the
// sealed photo is tied to.
func (s *Server) uploadSealed(w http.ResponseWriter, r *http.Request, hm *household.Home) {
	if contentType(r) != "application/octet-stream" {
		refuse(w, 415, "unsupported_type", "This household is encrypted: photos are sealed first. Reload Vesta.")
		return
	}
	id := r.URL.Query().Get("id")
	if !blobID.MatchString(id) {
		refuse(w, 400, "invalid_argument", "bad photo id")
		return
	}
	b, ok := body(w, r, maxAsset)
	if !ok {
		return
	}
	if len(b) == 0 {
		refuse(w, 400, "invalid_request", "empty")
		return
	}
	path := filepath.Join(hm.Assets, id+sealedExt)
	if _, err := os.Stat(path); err == nil {
		refuse(w, 409, "exists", "that photo id is taken")
		return
	}
	err := os.MkdirAll(hm.Assets, 0o755)
	if err == nil {
		err = statefile.WriteAtomic(path, b, 0o644)
	}
	if err != nil {
		log.Println("photo not saved:", err)
		refuse(w, 500, "unavailable", "could not save the photo")
		return
	}
	sendJSON(w, 200, map[string]any{"id": id, "url": "/_blob/" + id, "sizeBytes": len(b), "contentType": "application/octet-stream"})
}

const sealedExt = ".bin"

// blob serves a photo from any of the person's households.
func (s *Server) blob(w http.ResponseWriter, me account.Session, id string) {
	if blobID.MatchString(id) {
		for _, m := range s.accounts.Profile(me).Households {
			h, _ := s.accounts.Household(me.Account, m.ID)
			hm, err := s.homes.Get(h)
			if err != nil {
				continue
			}
			for ct, ext := range withSealed {
				b, err := os.ReadFile(filepath.Join(hm.Assets, id+ext))
				if err != nil {
					continue
				}
				h := w.Header()
				h.Set("Content-Type", ct)
				h.Set("Cache-Control", "private, max-age=31536000, immutable")
				h.Set("X-Content-Type-Options", "nosniff")
				w.Write(b)
				return
			}
		}
	}
	text(w, 404, "Not found")
}

// static serves the app's own files. index.html gets the parts that only apply when
// self-hosted: the manifest, the Home Screen icon and signing in, which then loads the rest.
func (s *Server) static(w http.ResponseWriter, name string) {
	if name == "" {
		name = "index.html"
	}
	b, err := fs.ReadFile(s.app, name) // refuses "..", absolute and unclean paths
	if err != nil {
		text(w, 404, "Not found")
		return
	}
	ext := path.Ext(name)
	if ext == ".html" {
		b = bytes.Replace(b, []byte("</head>"), []byte(`<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icon-180.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Vesta">
</head>`), 1)
		b = appScripts.ReplaceAll(b, nil)
		b = bytes.Replace(b, []byte("</body>"), []byte(`<script src="argon2.umd.min.js"></script>
<script src="keys.js"></script>
<script src="vault.js"></script>
<script src="auth.js"></script>
</body>`), 1)
	}
	ct := staticType[ext]
	if ct == "" {
		ct = "application/octet-stream"
	}
	h := w.Header()
	h.Set("Content-Type", ct)
	h.Set("Cache-Control", "no-cache")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Content-Security-Policy", csp)
	w.Write(b)
}
