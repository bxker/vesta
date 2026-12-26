package server

import (
	"encoding/json"
	"errors"
	"log"
	"net"
	"net/http"
	"strings"

	"github.com/bxker/vesta/internal/account"
)

// Routes for signing in, and for who is in a household. The rules are in package account.

// fail answers with an error a person can act on, or logs it and says to try again.
func fail(w http.ResponseWriter, err error) {
	var p *account.Problem
	if errors.As(err, &p) {
		refuse(w, p.Status, p.Code, p.Message)
		return
	}
	log.Println("error:", err)
	refuse(w, 500, "unavailable", "Something went wrong on the server. Try again.")
}

// done answers with v, or with the error if there is one.
func done(w http.ResponseWriter, v any, err error) {
	if err != nil {
		fail(w, err)
		return
	}
	if v == nil {
		v = map[string]bool{"ok": true}
	}
	sendJSON(w, 200, v)
}

// read decodes a JSON body; on failure it has already answered.
func read(w http.ResponseWriter, r *http.Request, into any) bool {
	if r.Method != http.MethodPost {
		refuse(w, 405, "invalid_argument", "method")
		return false
	}
	raw, ok := jsonBody(w, r, 16<<10)
	if !ok {
		return false
	}
	if json.Unmarshal(raw, into) != nil {
		fail(w, account.ErrBad)
		return false
	}
	return true
}

/* ---------- the session cookie ---------- */

// The __Host- name makes browsers insist on https, this exact host and path /. On
// http://localhost, for working on Vesta, a plain name is used instead.
func cookieFor(r *http.Request) http.Cookie {
	host := r.Host
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	c := http.Cookie{Name: "__Host-vesta", Path: "/", Secure: true, HttpOnly: true, SameSite: http.SameSiteStrictMode}
	if host == "localhost" || host == "127.0.0.1" {
		c.Name, c.Secure = "vesta", false
	}
	return c
}

func setCookie(w http.ResponseWriter, r *http.Request, token string) {
	c := cookieFor(r)
	c.Value, c.MaxAge = token, 400*24*3600 // the longest browsers keep; the server ends unused sessions sooner
	if token == "" {
		c.MaxAge = -1
	}
	http.SetCookie(w, &c)
}

func (s *Server) session(r *http.Request) (account.Session, string, bool) {
	c, err := r.Cookie(cookieFor(r).Name)
	if err != nil {
		return account.Session{}, "", false
	}
	me, ok := s.accounts.Session(c.Value)
	return me, c.Value, ok
}

func (s *Server) signedIn(w http.ResponseWriter, r *http.Request) (account.Session, bool) {
	me, _, ok := s.session(r)
	if !ok {
		fail(w, account.ErrSignIn)
	}
	return me, ok
}

// deviceName turns a User-Agent into something to recognize in the list of devices.
func deviceName(ua string) string {
	first := func(pairs ...string) string {
		for i := 0; i < len(pairs); i += 2 {
			if strings.Contains(ua, pairs[i]) {
				return pairs[i+1]
			}
		}
		return ""
	}
	on := first("iPhone", "iPhone", "iPad", "iPad", "Android", "Android", "Windows", "Windows PC", "Macintosh", "Mac", "CrOS", "Chromebook", "Linux", "Linux")
	in := first("Edg", "Edge", "OPR/", "Opera", "Firefox/", "Firefox", "FxiOS", "Firefox", "CriOS", "Chrome", "Chrome/", "Chrome", "Safari/", "Safari")
	switch {
	case on == "":
		return "Unknown device"
	case in == "": // an iPhone's Home Screen app doesn't say Safari
		return on + " app"
	}
	return on + ", " + in
}

/* ---------- /api/auth/ ---------- */

func (s *Server) auth(w http.ResponseWriter, r *http.Request, route string) {
	device := deviceName(r.UserAgent())
	entered := func(token string, err error) {
		if err == nil && token != "" {
			setCookie(w, r, token)
		}
		done(w, nil, err)
	}
	switch route { // without signing in
	case "me":
		me, token, ok := s.session(r)
		if !ok {
			setup := s.accounts.NeedsSetup()
			out := map[string]any{"signedIn": false, "setup": setup}
			if name := s.providerName(); name != "" {
				out["provider"] = name
			}
			if setup { // is there anything from before accounts to take over?
				hm, err := s.homes.Get(account.Household{})
				out["data"] = err == nil && hm.Count() > 0
			}
			sendJSON(w, 200, out)
			return
		}
		setCookie(w, r, token)
		sendJSON(w, 200, struct {
			account.Profile
			Provider string `json:"provider,omitempty"`
		}{s.accounts.Profile(me), s.providerName()})
		return
	case "params":
		var in struct{ Email string }
		if read(w, r, &in) {
			sendJSON(w, 200, s.accounts.PasswordParams(in.Email))
		}
		return
	case "setup":
		var in struct {
			Code string `json:"code"`
			account.Signup
			Household account.NewHousehold `json:"household"`
		}
		if read(w, r, &in) {
			// The first household is whatever data is already here: that stays readable until
			// it is moved (#20).
			if first, err := s.homes.Get(account.Household{}); err != nil || first.Count() > 0 {
				in.Household.Encrypted = false
			}
			entered(s.accounts.Setup(in.Code, in.Signup, in.Household, device))
		}
		return
	case "login":
		var in struct{ Email, Auth string }
		if read(w, r, &in) {
			entered(s.accounts.Login(in.Email, in.Auth, device))
		}
		return
	case "provider":
		var in struct{}
		if read(w, r, &in) {
			s.beginProvider(w, r, nil)
		}
		return
	case "provider/callback":
		if r.Method != http.MethodGet {
			refuse(w, 405, "invalid_argument", "method")
			return
		}
		s.callback(w, r)
		return
	case "recover":
		var in struct{ Email, Auth string }
		if read(w, r, &in) {
			key, err := s.accounts.RecoverKey(in.Email, in.Auth)
			done(w, map[string]string{"key": key}, err)
		}
		return
	case "reset":
		var in struct {
			Email, Auth string
			Password    account.Credentials
		}
		if read(w, r, &in) {
			entered(s.accounts.Reset(in.Email, in.Auth, in.Password, device))
		}
		return
	case "invite":
		var in struct{ ID, Auth string }
		if read(w, r, &in) {
			out, err := s.accounts.OpenInvite(s.maybe(r), in.ID, in.Auth)
			done(w, out, err)
		}
		return
	case "join":
		var in struct {
			ID, Auth, Key string
			Account       *account.Signup
		}
		if read(w, r, &in) {
			hid, token, err := s.accounts.Join(s.maybe(r), in.ID, in.Auth, in.Key, in.Account, device)
			if err == nil && token != "" {
				setCookie(w, r, token)
			}
			done(w, map[string]string{"household": hid}, err)
		}
		return
	}

	me, ok := s.signedIn(w, r)
	if !ok {
		return
	}
	switch route {
	case "devices":
		sendJSON(w, 200, map[string]any{"devices": s.accounts.Devices(me)})
	case "logout":
		var in struct{}
		if read(w, r, &in) {
			err := s.accounts.SignOut(me, me.ID)
			setCookie(w, r, "")
			done(w, nil, err)
		}
	case "remove-device":
		var in struct{ ID string }
		if read(w, r, &in) {
			done(w, nil, s.accounts.SignOut(me, in.ID))
		}
	case "password":
		var in struct {
			Auth     string
			Password account.Credentials
		}
		if read(w, r, &in) {
			done(w, nil, s.accounts.ChangePassword(me, in.Auth, in.Password))
		}
	case "recovery":
		var in struct {
			Auth     string
			Recovery account.Recovery
		}
		if read(w, r, &in) {
			done(w, nil, s.accounts.ChangeRecovery(me, in.Auth, in.Recovery))
		}
	case "provider/link":
		var in struct{ Auth string }
		if read(w, r, &in) {
			if err := s.accounts.Confirm(me, in.Auth); err != nil {
				fail(w, err)
				return
			}
			s.beginProvider(w, r, &me)
		}
	case "provider/unlink":
		var in struct{ ID string }
		if read(w, r, &in) {
			done(w, nil, s.accounts.Unlink(me, in.ID))
		}
	case "key-pair":
		var in account.KeyPair
		if read(w, r, &in) {
			done(w, nil, s.accounts.SetKeyPair(me, in))
		}
	case "household":
		var in account.NewHousehold
		if read(w, r, &in) {
			h, err := s.accounts.AddHousehold(me, in)
			done(w, map[string]string{"household": h.ID}, err)
		}
	default:
		refuse(w, 404, "not_found", "no such route")
	}
}

func (s *Server) maybe(r *http.Request) *account.Session {
	if me, _, ok := s.session(r); ok {
		return &me
	}
	return nil
}

/* ---------- /api/h/<household>/ ---------- */

func (s *Server) membership(w http.ResponseWriter, r *http.Request, me account.Session, hid, route string) {
	if route == "members" && r.Method == http.MethodGet {
		members, invites, err := s.accounts.Roster(me, hid)
		done(w, map[string]any{"members": members, "invites": invites}, err)
		return
	}
	var in struct {
		account.NewInvite
		ID, Account, Label string
		Owner              bool
	}
	if !read(w, r, &in) {
		return
	}
	switch route {
	case "label":
		done(w, nil, s.accounts.Relabel(me, hid, in.Label))
	case "claim":
		done(w, nil, s.accounts.Claim(me, hid, in.Person))
	case "invite":
		out, err := s.accounts.AddInvite(me, hid, in.NewInvite)
		done(w, out, err)
	case "cancel-invite":
		done(w, nil, s.accounts.CancelInvite(me, hid, in.ID))
	case "remove-member":
		done(w, nil, s.accounts.RemoveMember(me, hid, in.Account))
	case "owner":
		done(w, nil, s.accounts.SetOwner(me, hid, in.Account, in.Owner))
	default:
		refuse(w, 404, "not_found", "no such route")
	}
}
