// Package account is who may sign in, and to which households.
//
// Accounts, households, invites and sessions, kept in accounts.json.
//
// Keys are made and unlocked in the browser (web/app/auth.js). A password becomes two
// independent values there: one proves who you are and comes here, the other unlocks the
// account key and never does. Everything this package calls a key is encrypted ("sealed")
// and opaque to the server:
//
//	password or recovery code -> account key -> household key -> (next step) the data
//
// An invite holds a household key sealed with a secret that only its link carries.
package account

import (
	"crypto/ecdh"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/bxker/vesta/internal/b64"
	"github.com/bxker/vesta/internal/statefile"
)

// KDF is how a password is stretched in the browser (Argon2id). The server only stores
// it, and refuses settings weaker than OWASP's minimum.
type KDF struct {
	Salt string `json:"salt"`
	M    int    `json:"m"` // KiB
	T    int    `json:"t"`
	P    int    `json:"p"`
}

// Credentials come from the browser whenever a password is set.
type Credentials struct {
	KDF  KDF    `json:"kdf"`
	Auth string `json:"auth"` // proof of the password, 32 bytes
	Key  string `json:"key"`  // account key, sealed with the password
}

// Recovery comes from the browser whenever a recovery code is made.
type Recovery struct {
	Auth string `json:"auth"` // proof of the code, 32 bytes
	Key  string `json:"key"`  // account key, sealed with the code
}

// KeyPair lets a member hand this account a household key without an invite. Accounts from
// before 1.4 get theirs the next time one of their devices opens Vesta.
type KeyPair struct {
	Public  string `json:"public,omitempty"`  // P-256 point, uncompressed
	Private string `json:"private,omitempty"` // sealed with the account key
}

type account struct {
	ID          string `json:"id"`
	Email       string `json:"email"`
	KDF         KDF    `json:"kdf"`
	Auth        string `json:"auth"` // SHA-256 of the proof
	Key         string `json:"key"`
	RecoverAuth string `json:"recoverAuth"` // SHA-256 of the proof
	RecoverKey  string `json:"recoverKey"`
	KeyPair
	Logins  []login `json:"logins,omitempty"` // at a sign-in provider
	Created int64   `json:"created"`
}

type Household struct {
	ID      string `json:"id"`
	Label   string `json:"label"` // its name, sealed with the household key
	Dir     string `json:"dir"`   // under DATA_DIR; "" for the first household
	Created int64  `json:"created"`
	// Encrypted: the server keeps only documents and photos sealed with the household key.
	Encrypted bool `json:"encrypted,omitempty"`
}

type member struct {
	Account   string `json:"account"`
	Household string `json:"household"`
	Owner     bool   `json:"owner"`
	Person    string `json:"person"` // who they are in the household's own list of people
	Key       string `json:"key"`    // household key, sealed with the account key
	Joined    int64  `json:"joined"`
}

type invite struct {
	ID        string `json:"id"`
	Household string `json:"household"`
	By        string `json:"by"`
	Person    string `json:"person"`
	Auth      string `json:"auth"` // SHA-256 of the proof the link carries
	Key       string `json:"key"`  // household key, sealed with the link's secret
	Expires   int64  `json:"expires"`
}

type Session struct {
	ID      string `json:"id"`
	Account string `json:"account"`
	Device  string `json:"device"`
	Created int64  `json:"created"`
	Seen    int64  `json:"seen"`
}

type accountsState struct {
	Secret     string                `json:"secret"` // makes up salts for emails without an account
	Accounts   map[string]*account   `json:"accounts"`
	Households map[string]*Household `json:"households"`
	Members    []member              `json:"members"`
	Invites    map[string]*invite    `json:"invites"`
	Sessions   map[string]*Session   `json:"sessions"` // by SHA-256 of the cookie
}

const (
	sessionIdle   = 180 * 24 * time.Hour
	inviteLife    = 7 * 24 * time.Hour
	maxHouseholds = 20 // per account
	maxMembers    = 20 // per household
	maxInvites    = 20 // per household
)

type Accounts struct {
	file      *statefile.File
	mu        sync.Mutex
	st        accountsState
	firstCode string // set only while there are no accounts
	tries     map[string]*attempts
	now       func() time.Time
}

// Problem is an error the person can act on.
type Problem struct {
	Status        int
	Code, Message string
}

func (p *Problem) Error() string { return p.Message }

var personID = regexp.MustCompile(`^[A-Za-z0-9_\-.~:@+]+$`)

var (
	ErrSignIn    = &Problem{401, "sign_in", "Please sign in."}
	ErrDenied    = &Problem{403, "permission_denied", "You don't have access to that."}
	errOwnerOnly = &Problem{403, "permission_denied", "Only an owner of this household can do that."}
	errInvite    = &Problem{404, "not_found", "This invite has expired or was already used. Ask for a new one."}
	ErrBad       = &Problem{400, "invalid_argument", "That request doesn't look right."}
)

func Open(dir string) (*Accounts, error) {
	a := &Accounts{tries: map[string]*attempts{}, now: time.Now}
	a.file = statefile.New(filepath.Join(dir, "accounts.json"), 0o600, func() ([]byte, error) {
		a.mu.Lock()
		defer a.mu.Unlock()
		return statefile.Marshal(a.st)
	})
	raw, err := a.file.Read()
	if err == nil {
		err = json.Unmarshal(raw, &a.st)
		if err == nil && a.st.Secret == "" {
			err = errors.New("incomplete")
		}
	}
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, fmt.Errorf("accounts.json unreadable, refusing to start so nothing is overwritten: %w", err)
	}
	if a.st.Secret == "" {
		a.st.Secret = randomID(32)
	}
	if a.st.Accounts == nil {
		a.st.Accounts = map[string]*account{}
	}
	if a.st.Households == nil {
		a.st.Households = map[string]*Household{}
	}
	if a.st.Invites == nil {
		a.st.Invites = map[string]*invite{}
	}
	if a.st.Sessions == nil {
		a.st.Sessions = map[string]*Session{}
	}
	if len(a.st.Accounts) == 0 {
		a.firstCode = newSetupCode()
	}
	return a, nil
}

// SetupCode is what makes the first account, or "" once there is one.
func (a *Accounts) SetupCode() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.firstCode
}

func (a *Accounts) Flush() error { return a.file.Flush() }

// save writes accounts.json now: an account or a key must not be lost to a crash.
// Call it without holding mu.
func (a *Accounts) save() error {
	a.file.Changed()
	return a.file.Flush()
}

func randomID(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return b64.Encode(b)
}

// newSetupCode is short enough to type: 40 random bits, and guesses are throttled.
func newSetupCode() string {
	const letters = "ABCDEFGHJKMNPQRSTVWXYZ0123456789"
	b := make([]byte, 8)
	rand.Read(b)
	for i := range b {
		b[i] = letters[b[i]%32]
	}
	return string(b[:4]) + "-" + string(b[4:])
}

func Hash(s string) string {
	sum := sha256.Sum256([]byte(s))
	return b64.Encode(sum[:])
}

func same(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }

func cleanEmail(s string) (string, bool) {
	s = strings.ToLower(strings.TrimSpace(s))
	name, domain, ok := strings.Cut(s, "@")
	return s, ok && name != "" && domain != "" && len(s) <= 254 && !strings.ContainsAny(s, " \t\r\n<>\"")
}

func isProof(s string) bool  { return len(b64.Decode(s)) == 32 }
func isSealed(s string) bool { n := len(b64.Decode(s)); return n >= 28 && n <= 400 }
func isPerson(s string) bool { return s == "" || (len(s) <= 60 && personID.MatchString(s)) }

func (c Credentials) ok() bool {
	k := c.KDF
	return len(b64.Decode(k.Salt)) == 16 && k.M >= 19456 && k.M <= 1<<20 && k.T >= 2 && k.T <= 20 && k.P >= 1 && k.P <= 8 && isProof(c.Auth) && isSealed(c.Key)
}

func (k KeyPair) ok() bool {
	_, err := ecdh.P256().NewPublicKey(b64.Decode(k.Public))
	return err == nil && isSealed(k.Private)
}

func (r Recovery) ok() bool { return isProof(r.Auth) && isSealed(r.Key) }
