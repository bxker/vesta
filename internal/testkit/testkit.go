// Package testkit runs a whole server on a temporary folder, for the tests of its packages.
package testkit

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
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
	"github.com/bxker/vesta/internal/server"
	"github.com/bxker/vesta/internal/store"
	"github.com/bxker/vesta/web"
)

// Kit is a server, and who and where its requests are for.
type Kit struct {
	*testing.T
	Dir      string
	Accounts *account.Accounts
	Homes    *household.Homes
	Store    *store.Store // the first household's
	Push     *push.Service
	Server   *server.Server
	Cookie   string // who Do signs its requests as
	HID      string // the household API points at
}

const (
	JSON = "application/json"
	Doc  = "doc?path=items/a"
)

// Start opens the server on dir, as at a start of the program.
func Start(t *testing.T, dir string) *Kit {
	t.Helper()
	a, err := account.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	hs, err := household.Open(dir, a)
	if err != nil {
		t.Fatal(err)
	}
	first, err := hs.Get(account.Household{})
	if err != nil {
		t.Fatal(err)
	}
	p, err := push.Open(dir, "https://example.com", hs)
	if err != nil {
		t.Fatal(err)
	}
	// Finish delayed saves with the test, before its folder and time zone go.
	t.Cleanup(func() {
		if err := errors.Join(a.Flush(), hs.Flush(), p.Flush()); err != nil {
			t.Error(err)
		}
	})
	return &Kit{T: t, Dir: dir, Accounts: a, Homes: hs, Store: first.Store, Push: p, Server: server.New(web.App(), hs, p, []string{"vesta"})}
}

// Setup is a server that ana has set up, with requests sent as her.
func Setup(t *testing.T) *Kit {
	t.Helper()
	f := Start(t, t.TempDir())
	f.SignUp()
	return f
}

func (f *Kit) SignUp() {
	f.Helper()
	w := f.Do("POST", "/api/auth/setup", JSON, `{"code":"`+f.Accounts.SetupCode()+`",`+NewAccount("ana@example.com")+`,"household":{"key":"`+Sealed+`","label":"`+Sealed+`"}}`)
	f.Want(200, w)
	f.Cookie = CookieOf(w)
	f.HID = f.Accounts.All()[0].ID
}

// Encrypted makes a new encrypted household as the current person, and points API at it.
func (f *Kit) Encrypted() string {
	f.Helper()
	var out struct{ Household string }
	f.OK(json.Unmarshal([]byte(f.Want(200, f.Do("POST", "/api/auth/household", JSON, `{"key":"`+Sealed+`","label":"`+Sealed+`","encrypted":true}`))), &out))
	f.HID = out.Household
	return out.Household
}

// API is a route in the current household.
func (f *Kit) API(route string) string { return "/api/h/" + f.HID + "/" + route }

func CookieOf(w *httptest.ResponseRecorder) string {
	for _, c := range w.Result().Cookies() {
		return c.Name + "=" + c.Value
	}
	return ""
}

// Do sends a request as the app would; with an empty contentType, without its header too.
func (f *Kit) Do(method, url, contentType, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, url, strings.NewReader(body))
	r.Host = "vesta"
	if f.Cookie != "" {
		r.Header.Set("Cookie", f.Cookie)
	}
	if contentType != "" {
		r.Header.Set("Content-Type", contentType)
		r.Header.Set("X-Vesta", "1")
	}
	w := httptest.NewRecorder()
	f.Server.ServeHTTP(w, r)
	return w
}

func (f *Kit) Want(code int, w *httptest.ResponseRecorder) string {
	f.Helper()
	if w.Code != code {
		f.Errorf("status %d, want %d: %s", w.Code, code, w.Body)
	}
	return w.Body.String()
}

func (f *Kit) Post(url, body string) (int, string) {
	w := f.Do("POST", url, JSON, body)
	return w.Code, w.Body.String()
}

// OK stops the test on an error.
func (f *Kit) OK(err error) {
	f.Helper()
	if err != nil {
		f.Fatal(err)
	}
}

// Sealed stands in for any encrypted value: the server never looks inside.
var Sealed = b64.Encode(make([]byte, 60))

func Proof(s string) string {
	sum := sha256.Sum256([]byte(s))
	return b64.Encode(sum[:])
}

func NewCredentials(password string) string {
	return `"kdf":{"salt":"` + b64.Encode(make([]byte, 16)) + `","m":65536,"t":3,"p":1},"auth":"` + Proof(password) + `","key":"` + Sealed + `"`
}

// NewAccount's password is "pw <email>" and its recovery code "code <email>".
func NewAccount(email string) string {
	return `"email":"` + email + `",` + NewCredentials("pw "+email) + `,"recovery":{"auth":"` + Proof("code "+email) + `","key":"` + Sealed + `"}`
}

// As runs some requests as someone else.
func (f *Kit) As(cookie string, run func()) {
	old := f.Cookie
	f.Cookie = cookie
	defer func() { f.Cookie = old }()
	run()
}

// Invite makes one as the current person and returns what the link would carry.
func (f *Kit) Invite(person string) string {
	f.Helper()
	var out struct{ ID string }
	f.OK(json.Unmarshal([]byte(f.Want(200, f.Do("POST", f.API("invite"), JSON, `{"auth":"`+Proof("link")+`","key":"`+Sealed+`","person":"`+person+`"}`))), &out))
	return `"id":"` + out.ID + `","auth":"` + Proof("link") + `"`
}

// Join invites a new account into the current household, and returns its cookie.
func (f *Kit) Join(email, person string) (cookie string) {
	f.Helper()
	link := f.Invite(person)
	f.As("", func() {
		w := f.Do("POST", "/api/auth/join", JSON, `{`+link+`,"key":"`+Sealed+`","account":{`+NewAccount(email)+`}}`)
		f.Want(200, w)
		cookie = CookieOf(w)
	})
	return cookie
}

func (f *Kit) Login(email, password string) (cookie string) {
	f.Helper()
	f.As("", func() {
		w := f.Do("POST", "/api/auth/login", JSON, `{"email":"`+email+`","auth":"`+Proof(password)+`"}`)
		f.Want(200, w)
		cookie = CookieOf(w)
	})
	return cookie
}

// AccountsFile is accounts.json as it is on disk now.
func (f *Kit) AccountsFile() []byte {
	f.Helper()
	f.OK(f.Accounts.Flush())
	raw, err := os.ReadFile(filepath.Join(f.Dir, "accounts.json"))
	f.OK(err)
	return raw
}

func (f *Kit) AccountID(email string) string {
	f.Helper()
	var file struct {
		Accounts map[string]struct{ Email string }
	}
	f.OK(json.Unmarshal(f.AccountsFile(), &file))
	for id, a := range file.Accounts {
		if a.Email == email {
			return id
		}
	}
	f.Fatal("no account ", email)
	return ""
}

/* ---------- time ---------- */

func InZone(t *testing.T, name string) {
	loc, err := time.LoadLocation(name)
	if err != nil {
		t.Fatal(err)
	}
	old := time.Local
	time.Local = loc
	t.Cleanup(func() { time.Local = old })
}

func At(t *testing.T, day, clock string) time.Time {
	t.Helper()
	m, err := time.ParseInLocation("2006-01-02 15:04", day+" "+clock, time.Local)
	if err != nil {
		t.Fatal(err)
	}
	return m
}

func Equal(t *testing.T, got []string, want ...string) {
	t.Helper()
	if strings.Join(got, "\n--\n") != strings.Join(want, "\n--\n") {
		t.Errorf("got  %q\nwant %q", got, want)
	}
}
