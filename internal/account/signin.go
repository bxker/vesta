package account

import (
	"crypto/hmac"
	"crypto/sha256"
	"github.com/bxker/vesta/internal/b64"
	"strings"
)

func (a *Accounts) byEmail(email string) *account {
	for _, x := range a.st.Accounts {
		if x.Email == email {
			return x
		}
	}
	return nil
}

// PasswordParams returns how to stretch a password for this email. For an email without an
// account the answer is made up but steady, so it doesn't say which emails have one.
func (a *Accounts) PasswordParams(email string) KDF {
	email, _ = cleanEmail(email)
	a.mu.Lock()
	defer a.mu.Unlock()
	if x := a.byEmail(email); x != nil {
		return x.KDF
	}
	h := hmac.New(sha256.New, []byte(a.st.Secret))
	h.Write([]byte(email))
	return KDF{Salt: b64.Encode(h.Sum(nil)[:16]), M: 65536, T: 3, P: 1}
}

type Signup struct {
	Email string `json:"email"`
	Credentials
	Recovery Recovery `json:"recovery"`
}

// create adds an account. Call it with mu held.
func (a *Accounts) create(s Signup) (*account, error) {
	email, ok := cleanEmail(s.Email)
	if !ok {
		return nil, &Problem{400, "invalid_argument", "That doesn't look like an email address."}
	}
	if !s.Credentials.ok() || !s.Recovery.ok() {
		return nil, ErrBad
	}
	if a.byEmail(email) != nil {
		return nil, &Problem{409, "exists", "There's already an account with that email. Sign in instead."}
	}
	x := &account{ID: randomID(12), Email: email, KDF: s.KDF, Auth: Hash(s.Auth), Key: s.Key, RecoverAuth: Hash(s.Recovery.Auth), RecoverKey: s.Recovery.Key, Created: a.now().UnixMilli()}
	a.st.Accounts[x.ID] = x
	return x, nil
}

func (a *Accounts) NeedsSetup() bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return len(a.st.Accounts) == 0
}

type NewHousehold struct {
	Key       string `json:"key"`
	Label     string `json:"label"`
	Encrypted bool   `json:"encrypted"`
}

func (n NewHousehold) ok() bool { return isSealed(n.Key) && isSealed(n.Label) }

// Setup makes the first account. It owns the first household, which is whatever data
// was already on the server.
func (a *Accounts) Setup(code string, s Signup, h NewHousehold, device string) (token string, err error) {
	err = func() error {
		a.mu.Lock()
		defer a.mu.Unlock()
		if len(a.st.Accounts) > 0 {
			return &Problem{409, "exists", "Vesta is already set up. Sign in, or ask for an invite."}
		}
		if err := a.attempt("setup"); err != nil {
			return err
		}
		if !same(strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(code), "-", "")), strings.ReplaceAll(a.firstCode, "-", "")) {
			return &Problem{403, "wrong_code", "That setup code isn't right. It's in the server's log, and changes when Vesta restarts."}
		}
		a.succeeded("setup")
		if !h.ok() {
			return ErrBad
		}
		x, err := a.create(s)
		if err != nil {
			return err
		}
		hh := &Household{ID: randomID(9), Label: h.Label, Created: a.now().UnixMilli(), Encrypted: h.Encrypted}
		a.st.Households[hh.ID] = hh
		a.st.Members = append(a.st.Members, member{Account: x.ID, Household: hh.ID, Owner: true, Key: h.Key, Joined: a.now().UnixMilli()})
		token, a.firstCode = a.newSession(x.ID, device), ""
		return nil
	}()
	if err != nil {
		return "", err
	}
	return token, a.save()
}

func (a *Accounts) Login(email, auth, device string) (token string, err error) {
	err = func() error {
		a.mu.Lock()
		defer a.mu.Unlock()
		email, _ := cleanEmail(email)
		if err := a.attempt("login:" + email); err != nil {
			return err
		}
		x := a.byEmail(email)
		if x == nil || !same(Hash(auth), x.Auth) {
			return &Problem{403, "wrong_password", "That email and password don't match."}
		}
		a.succeeded("login:" + email)
		token = a.newSession(x.ID, device)
		return nil
	}()
	if err != nil {
		return "", err
	}
	return token, a.save()
}

// recoverable checks a recovery code. Call it with mu held.
func (a *Accounts) recoverable(email, auth string) (*account, error) {
	email, _ = cleanEmail(email)
	if err := a.attempt("recover:" + email); err != nil {
		return nil, err
	}
	x := a.byEmail(email)
	if x == nil || !same(Hash(auth), x.RecoverAuth) {
		return nil, &Problem{403, "wrong_code", "That email and recovery code don't match."}
	}
	a.succeeded("recover:" + email)
	return x, nil
}

func (a *Accounts) RecoverKey(email, auth string) (string, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	x, err := a.recoverable(email, auth)
	if err != nil {
		return "", err
	}
	return x.RecoverKey, nil
}

// Reset sets a new password with the recovery code, and signs out every device.
func (a *Accounts) Reset(email, auth string, c Credentials, device string) (token string, err error) {
	err = func() error {
		a.mu.Lock()
		defer a.mu.Unlock()
		x, err := a.recoverable(email, auth)
		if err != nil {
			return err
		}
		if !c.ok() {
			return ErrBad
		}
		x.KDF, x.Auth, x.Key = c.KDF, Hash(c.Auth), c.Key
		a.endSessions(func(s *Session) bool { return s.Account == x.ID })
		token = a.newSession(x.ID, device)
		return nil
	}()
	if err != nil {
		return "", err
	}
	return token, a.save()
}

// confirm checks the password again before something sensitive. Call it with mu held.
func (a *Accounts) confirm(s Session, auth string) (*account, error) {
	if err := a.attempt("confirm:" + s.Account); err != nil {
		return nil, err
	}
	x := a.st.Accounts[s.Account]
	if x == nil || !same(Hash(auth), x.Auth) {
		return nil, &Problem{403, "wrong_password", "That password isn't right."}
	}
	a.succeeded("confirm:" + s.Account)
	return x, nil
}

// ChangePassword also signs out every other device.
func (a *Accounts) ChangePassword(s Session, old string, c Credentials) error {
	err := func() error {
		a.mu.Lock()
		defer a.mu.Unlock()
		x, err := a.confirm(s, old)
		if err != nil {
			return err
		}
		if !c.ok() {
			return ErrBad
		}
		x.KDF, x.Auth, x.Key = c.KDF, Hash(c.Auth), c.Key
		a.endSessions(func(o *Session) bool { return o.Account == s.Account && o.ID != s.ID })
		return nil
	}()
	if err != nil {
		return err
	}
	return a.save()
}

func (a *Accounts) ChangeRecovery(s Session, auth string, r Recovery) error {
	err := func() error {
		a.mu.Lock()
		defer a.mu.Unlock()
		x, err := a.confirm(s, auth)
		if err != nil {
			return err
		}
		if !r.ok() {
			return ErrBad
		}
		x.RecoverAuth, x.RecoverKey = Hash(r.Auth), r.Key
		return nil
	}()
	if err != nil {
		return err
	}
	return a.save()
}

// SetKeyPair stores the account's key pair. The first one stays: other people may already
// have used it, and two devices may offer one at the same moment.
func (a *Accounts) SetKeyPair(s Session, k KeyPair) error {
	err := func() error {
		a.mu.Lock()
		defer a.mu.Unlock()
		x := a.st.Accounts[s.Account]
		if x == nil {
			return ErrSignIn
		}
		if !k.ok() {
			return ErrBad
		}
		if x.Public != "" {
			return &Problem{409, "exists", "This account already has a key pair."}
		}
		x.KeyPair = k
		return nil
	}()
	if err != nil {
		return err
	}
	return a.save()
}
