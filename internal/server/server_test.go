package server_test

import (
	"bufio"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/bxker/vesta/internal/account"
	"github.com/bxker/vesta/internal/b64"
	"github.com/bxker/vesta/internal/household"
	"github.com/bxker/vesta/internal/push"
	"github.com/bxker/vesta/internal/store"
	"github.com/bxker/vesta/internal/testkit"
)

func TestHosts(t *testing.T) {
	f := testkit.Setup(t)
	for host, code := range map[string]int{
		"vesta": 200, "VESTA:80": 200, "vesta.example.ts.net": 200, "localhost:8080": 200, "192.168.1.10": 200, "10.0.0.5:80": 200, "[::1]:8080": 200, "[::1]": 200,
		"evil.example": 421, "evil.example:8080": 421, "other.example.ts.net": 421, "vesta.evil.example": 421, "vesta.a.ts.net.evil.example": 421, "": 421,
	} {
		r := httptest.NewRequest("GET", "/api/auth/me", nil)
		r.Host = host
		w := httptest.NewRecorder()
		f.Server.ServeHTTP(w, r)
		if w.Code != code {
			t.Errorf("host %q: %d, want %d", host, w.Code, code)
		}
	}
	r := httptest.NewRequest("GET", "/healthz", nil)
	r.Host = "anything.example"
	w := httptest.NewRecorder()
	f.Server.ServeHTTP(w, r)
	f.Want(200, w)
}

func TestWritesNeedTheAppHeaderAndJSON(t *testing.T) {
	f := testkit.Setup(t)
	f.Want(403, f.Do("PUT", f.API(testkit.Doc), "", `{"x":1}`))
	f.Want(403, f.Do("DELETE", f.API(testkit.Doc), "", ""))
	f.Want(403, f.Do("POST", f.API("assets"), "", "png"))
	f.Want(415, f.Do("PUT", f.API(testkit.Doc), "text/plain", `{"x":1}`))
	for _, bad := range []string{`[1]`, `null`, `"x"`, `{"x":`, ``, `{} {}`} {
		f.Want(400, f.Do("PUT", f.API(testkit.Doc), testkit.JSON, bad))
	}
	for _, path := range []string{"items", "items/a/b", "items/..", "items/a%20b", "", "/items/a"} {
		f.Want(400, f.Do("PUT", f.API("doc?path="+path), testkit.JSON, `{}`))
	}
	f.Want(400, f.Do("PUT", f.API(testkit.Doc), testkit.JSON, `{"x":"`+strings.Repeat("a", store.MaxDoc)+`"}`))
	f.Want(413, f.Do("PUT", f.API(testkit.Doc), testkit.JSON, `{"x":"`+strings.Repeat("a", store.MaxDoc+2000)+`"}`))
	if w := f.Do("OPTIONS", f.API(testkit.Doc), "", ""); w.Code != 403 || w.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Error("a CORS preflight must never be approved")
	}
	if n := f.Store.Count(); n != 0 {
		t.Errorf("%d documents written by refused requests", n)
	}
}

func TestDocumentsSurviveARestart(t *testing.T) {
	dir := t.TempDir()
	f := testkit.Start(t, dir)
	f.SignUp()
	body := `{"title":"<b>& \u2028 日本","n":1.50,"big":12345678901234567890,"z":null}`
	f.Want(200, f.Do("PUT", f.API(testkit.Doc), testkit.JSON+"; charset=utf-8", body))
	f.Want(200, f.Do("PUT", f.API("doc?path=items/b"), testkit.JSON, `{"x":1}`))
	f.Want(200, f.Do("DELETE", f.API("doc?path=items/b"), testkit.JSON, ""))
	if err := f.Store.Flush(); err != nil {
		t.Fatal(err)
	}
	again := testkit.Start(t, dir)
	again.Cookie, again.HID = f.Cookie, f.HID // still signed in
	if got, want := again.Want(200, again.Do("GET", again.API("all"), "", "")), `{"docs":{"items/a":`+body+`}}`; got != want {
		t.Errorf("got  %s\nwant %s", got, want)
	}
}

// Installs from before accounts have a db.json, push.json and vapid.json. Their data becomes
// the first household; their devices keep their choices but must sign in to get anything.
func TestOpensFilesFromBeforeAccounts(t *testing.T) {
	dir := t.TempDir()
	write := func(name, s string) {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(s), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("db.json", `{"v":1,"savedAt":"2026-12-21T00:00:00.000Z","docs":{"items/a":{"data":{"x":1},"t":1797811200000}}}`)
	write("vapid.json", `{"jwk":{"key_ops":["sign"],"ext":true,"kty":"EC","x":"axfR8uEsQkf4vOblY6RA8ncDfYEt6zOg9KE5RdiYwpY","y":"T-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU","crv":"P-256","d":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE"}}`)
	write("push.json", `{"subs":[{"endpoint":"https://web.push.apple.com/a","keys":{"p256dh":"x","auth":"y"},"person":null,"prefs":{"reminders":true,"changes":false},"created":1797811200000}],"sent":{"am:2026-12-21":1797861600000},"lastRun":1797861600123}`)
	f := testkit.Start(t, dir)
	f.Want(401, f.Do("GET", "/api/db/all", "", "")) // nothing without an account
	f.SignUp()
	if got := f.Want(200, f.Do("GET", f.API("all"), "", "")); got != `{"docs":{"items/a":{"x":1}}}` {
		t.Error(got)
	}
	if want := "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU"; f.Push.PublicKey != want {
		t.Error("push key changed, which would cut off every device")
	}
	if got := f.Want(200, f.Do("POST", "/api/push/status", testkit.JSON, `{"endpoint":"https://web.push.apple.com/a"}`)); got != `{"prefs":{"reminders":true,"changes":false},"subscribed":false}` {
		t.Error(got)
	}
}

func TestDamagedFilesAreNeverReplaced(t *testing.T) {
	for _, name := range []string{"db.json", "vapid.json", "push.json", "accounts.json"} {
		dir := t.TempDir()
		file := filepath.Join(dir, name)
		os.WriteFile(file, []byte(`{"docs":`), 0o644)
		a, err := account.Open(dir)
		if err == nil {
			var hs *household.Homes
			if hs, err = household.Open(dir, a); err == nil {
				_, err = push.Open(dir, "", hs)
			}
		}
		if err == nil {
			t.Errorf("started with a damaged %s", name)
		}
		if b, _ := os.ReadFile(file); string(b) != `{"docs":` {
			t.Errorf("%s was overwritten", name)
		}
	}
}

func TestPhotos(t *testing.T) {
	f := testkit.Setup(t)
	f.Want(415, f.Do("POST", f.API("assets"), "image/svg+xml", "<svg/>"))
	f.Want(400, f.Do("POST", f.API("assets"), "image/png", ""))
	var out struct{ URL string }
	json.Unmarshal([]byte(f.Want(200, f.Do("POST", f.API("assets"), "image/png", "png"))), &out)
	w := f.Do("GET", out.URL, "", "")
	if f.Want(200, w) != "png" || w.Header().Get("Content-Type") != "image/png" {
		t.Error("photo came back different")
	}
	f.Want(404, f.Do("GET", "/_blob/../db.json", "", ""))
	f.Want(404, f.Do("GET", "/_blob/"+strings.Repeat("0", 32), "", ""))
}

func TestStaticFiles(t *testing.T) {
	f := testkit.Setup(t)
	page := f.Want(200, f.Do("GET", "/", "", ""))
	for _, s := range []string{`<link rel="manifest" href="manifest.webmanifest">`, `<link rel="apple-touch-icon" href="icon-180.png">`,
		"<script src=\"argon2.umd.min.js\"></script>\n<script src=\"keys.js\"></script>\n<script src=\"vault.js\"></script>\n<script src=\"auth.js\"></script>\n</body>"} {
		if !strings.Contains(page, s) {
			t.Error("page lacks", s)
		}
	}
	if strings.Contains(page, `src="core.js"`) {
		t.Error("the app loads before anyone signs in")
	}
	// The page may talk to its own server and, for the weather on Today, to Open-Meteo only.
	csp := f.Do("GET", "/", "", "").Header().Get("Content-Security-Policy")
	if !strings.Contains(csp, "connect-src 'self' https://api.open-meteo.com https://geocoding-api.open-meteo.com;") {
		t.Error("connect-src:", csp)
	}
	if ct := f.Do("GET", "/manifest.webmanifest", "", "").Header().Get("Content-Type"); ct != "application/manifest+json" {
		t.Error(ct)
	}
	f.Want(200, f.Do("GET", "/sw.js", "", ""))
	for _, p := range []string{"/nope", "/../go.mod", "/%2e%2e/go.mod", "/..%2fgo.mod", "//etc/passwd", "/app/"} {
		f.Want(404, f.Do("GET", p, "", ""))
	}
}

func TestLiveUpdates(t *testing.T) {
	f := testkit.Setup(t)
	ts := httptest.NewServer(f.Server)
	defer ts.Close()
	req, _ := http.NewRequest("GET", ts.URL+f.API("events"), nil)
	req.Host = "vesta"
	req.Header.Set("Cookie", f.Cookie)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	lines := make(chan string, 20)
	go func() {
		for sc := bufio.NewScanner(res.Body); sc.Scan(); {
			if sc.Text() != "" {
				lines <- sc.Text()
			}
		}
		close(lines)
	}()
	next := func() string {
		select {
		case l := <-lines:
			return l
		case <-time.After(5 * time.Second):
			t.Fatal("no update within 5 seconds")
			return ""
		}
	}
	if l := next(); l != "retry: 3000" {
		t.Error(l)
	}
	f.Do("PUT", f.API(testkit.Doc), testkit.JSON, `{"x":"<1>"}`)
	f.Do("DELETE", f.API(testkit.Doc), testkit.JSON, "")
	if l := next(); !strings.HasPrefix(l, `data: {"path":"items/a","data":{"x":"<1>"},"t":`) {
		t.Error(l)
	}
	if l := next(); !strings.HasPrefix(l, `data: {"path":"items/a","data":null,"t":`) {
		t.Error(l)
	}
	// Signed out: the stream ends instead of carrying the next change.
	f.Want(200, f.Do("POST", "/api/auth/logout", testkit.JSON, "{}"))
	if _, _, err := f.Store.Put("items/a", json.RawMessage(`{"secret":1}`)); err != nil {
		t.Fatal(err)
	}
	select {
	case l, open := <-lines:
		if open {
			t.Error("still sent after signing out:", l)
		}
	case <-time.After(5 * time.Second):
		t.Error("stream still open after signing out")
	}
}

func TestPushRoutes(t *testing.T) {
	f := testkit.Setup(t)
	key, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	sub := func(endpoint string) string {
		return `{"subscription":{"endpoint":"` + endpoint + `","expirationTime":null,"keys":{"p256dh":"` + b64.Encode(key.PublicKey().Bytes()) + `","auth":"` + b64.Encode(make([]byte, 16)) + `"}}}`
	}
	const url = "https://web.push.apple.com/abc"
	f.Want(403, f.Do("POST", "/api/push/subscribe", "", sub(url)))
	f.Want(400, f.Do("POST", "/api/push/subscribe", testkit.JSON, sub("https://evil.example/abc")))
	f.Want(400, f.Do("POST", "/api/push/subscribe", testkit.JSON, `{"subscription":{"endpoint":"`+url+`","keys":{"p256dh":"AAAA","auth":"AAAA"}}}`))
	f.Want(200, f.Do("POST", "/api/push/subscribe", testkit.JSON, sub(url)))
	status := func() string {
		return f.Want(200, f.Do("POST", "/api/push/status", testkit.JSON, `{"endpoint":"`+url+`"}`))
	}
	if s := status(); s != `{"prefs":{"reminders":true,"changes":true},"subscribed":true}` {
		t.Error(s)
	}
	f.Want(200, f.Do("POST", "/api/push/unsubscribe", testkit.JSON, `{"endpoint":"`+url+`"}`))
	if s := status(); s != `{"subscribed":false}` {
		t.Error(s)
	}
	f.Want(404, f.Do("POST", "/api/push/test", testkit.JSON, `{"endpoint":"`+url+`"}`))
	f.Want(404, f.Do("POST", "/api/push/nope", testkit.JSON, `{}`))
}

// Every route that touches a household, asked for by someone signed out, by someone from
// another household, and by a member who was removed.
func TestOnlyMembersGetIn(t *testing.T) {
	f := testkit.Setup(t)
	f.Want(200, f.Do("PUT", f.API(testkit.Doc), testkit.JSON, `{"secret":true}`))
	var photo struct{ URL string }
	json.Unmarshal([]byte(f.Want(200, f.Do("POST", f.API("assets"), "image/png", "png"))), &photo)

	ben := f.Join("ben@example.com", "")
	cat := f.Join("cat@example.com", "")
	home := f.HID
	f.As(cat, func() { // cat has a household of her own, and leaves ana's
		var out struct{ Household string }
		json.Unmarshal([]byte(f.Want(200, f.Do("POST", "/api/auth/household", testkit.JSON, `{"key":"`+testkit.Sealed+`","label":"`+testkit.Sealed+`"}`))), &out)
		f.Want(200, f.Do("POST", f.API("remove-member"), testkit.JSON, `{"account":"`+f.AccountID("cat@example.com")+`"}`))
		f.HID = out.Household
		f.Want(200, f.Do("PUT", f.API(testkit.Doc), testkit.JSON, `{"cats":true}`))
		if got := f.Want(200, f.Do("GET", f.API("all"), "", "")); got != `{"docs":{"items/a":{"cats":true}}}` {
			t.Error("household data mixed up:", got)
		}
		f.HID = home
	})
	f.As(ben, func() {
		f.Want(200, f.Do("GET", f.API("all"), "", ""))
		f.Want(200, f.Do("GET", photo.URL, "", ""))
	})
	f.Want(200, f.Do("POST", f.API("remove-member"), testkit.JSON, `{"account":"`+f.AccountID("ben@example.com")+`"}`))

	for who, c := range map[string]struct {
		cookie string
		code   int
	}{"signed out": {"", 401}, "made-up cookie": {"__Host-vesta=" + testkit.Proof("made up"), 401}, "removed": {ben, 403}, "another household": {cat, 403}} {
		f.As(c.cookie, func() {
			for _, q := range [][3]string{
				{"GET", "all"}, {"GET", "events"}, {"GET", "members"}, {"PUT", testkit.Doc, `{"x":1}`}, {"DELETE", testkit.Doc}, {"POST", "assets", "png"},
				{"POST", "label", `{"label":"` + testkit.Sealed + `"}`}, {"POST", "claim", `{"person":"p1"}`}, {"POST", "invite", `{"auth":"` + testkit.Proof("x") + `","key":"` + testkit.Sealed + `"}`},
				{"POST", "cancel-invite", `{}`}, {"POST", "remove-member", `{"account":"x"}`}, {"POST", "owner", `{"account":"x","owner":true}`}, {"POST", "nope", `{}`},
			} {
				if w := f.Do(q[0], f.API(q[1]), testkit.JSON, q[2]); w.Code != c.code || strings.Contains(w.Body.String(), "secret") {
					t.Errorf("%s: %s %s: %d %s", who, q[0], q[1], w.Code, w.Body)
				}
			}
			if w := f.Do("GET", photo.URL, "", ""); w.Code != 401 && w.Code != 404 {
				t.Errorf("%s got the photo: %d", who, w.Code)
			}
		})
	}
	f.As("", func() {
		for _, p := range []string{"/api/auth/devices", "/api/auth/logout", "/api/auth/password", "/api/auth/recovery", "/api/auth/household", "/api/auth/remove-device", "/api/push/key", "/api/push/subscribe", "/api/db/all", "/api/anything"} {
			f.Want(401, f.Do("POST", p, testkit.JSON, `{}`))
		}
	})
	if got := f.Want(200, f.Do("GET", f.API("all"), "", "")); got != `{"docs":{"items/a":{"secret":true}}}` {
		t.Error("changed by someone who shouldn't:", got)
	}
}

func TestBackupStatusNeedsSignIn(t *testing.T) {
	f := testkit.Setup(t)
	if got := f.Want(200, f.Do("GET", "/api/backup", "", "")); got != `{"on":false,"last":0,"failed":false,"days":0}` {
		t.Error(got)
	}
	f.As("", func() { f.Want(401, f.Do("GET", "/api/backup", "", "")) })
}

func TestFullStoreRefusesMore(t *testing.T) {
	f := testkit.Setup(t)
	big := json.RawMessage(`{"x":"` + strings.Repeat("a", store.MaxDoc-20) + `"}`)
	for i := 0; ; i++ {
		if _, _, err := f.Store.Put(fmt.Sprint("items/", i), big); err != nil {
			break
		}
		if i > 1000 {
			t.Fatal("no limit")
		}
	}
	f.Want(507, f.Do("PUT", f.API(testkit.Doc), testkit.JSON, string(big)))
}
