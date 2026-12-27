package account

import (
	"slices"
	"strings"
)

// membership needs mu held.
func (a *Accounts) membership(acct, hid string) (*member, bool) {
	for i := range a.st.Members {
		if m := &a.st.Members[i]; m.Account == acct && m.Household == hid {
			return m, true
		}
	}
	return nil, false
}

// Household returns a household the account is in.
func (a *Accounts) Household(acct, hid string) (Household, bool) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if _, ok := a.membership(acct, hid); !ok {
		return Household{}, false
	}
	return *a.st.Households[hid], true
}

type Membership struct {
	ID        string `json:"id"`
	Label     string `json:"label"`
	Key       string `json:"key"`
	Owner     bool   `json:"owner"`
	Person    string `json:"person"`
	Encrypted bool   `json:"encrypted"`
}

type Profile struct {
	SignedIn bool   `json:"signedIn"`
	Account  string `json:"account"`
	Email    string `json:"email"`
	KDF      KDF    `json:"kdf"`
	Key      string `json:"key"`
	KeyPair
	Logins     []LoginInfo  `json:"logins"`
	Households []Membership `json:"households"`
}

func (a *Accounts) Profile(s Session) Profile {
	a.mu.Lock()
	defer a.mu.Unlock()
	x := a.st.Accounts[s.Account]
	out := Profile{true, x.ID, x.Email, x.KDF, x.Key, x.KeyPair, []LoginInfo{}, []Membership{}}
	for _, l := range x.Logins {
		out.Logins = append(out.Logins, LoginInfo{l.ID, l.Label})
	}
	for _, m := range a.st.Members {
		if m.Account == x.ID {
			out.Households = append(out.Households, Membership{m.Household, a.st.Households[m.Household].Label, m.Key, m.Owner, m.Person, a.st.Households[m.Household].Encrypted})
		}
	}
	return out
}

// All lists every household, the first one first.
func (a *Accounts) All() []Household {
	a.mu.Lock()
	defer a.mu.Unlock()
	var out []Household
	for _, h := range a.st.Households {
		out = append(out, *h)
	}
	slices.SortFunc(out, func(x, y Household) int { return strings.Compare(x.Dir, y.Dir) })
	return out
}

func (a *Accounts) AddHousehold(s Session, n NewHousehold) (Household, error) {
	h, err := func() (Household, error) {
		a.mu.Lock()
		defer a.mu.Unlock()
		if !n.ok() {
			return Household{}, ErrBad
		}
		count := 0
		for _, m := range a.st.Members {
			if m.Account == s.Account {
				count++
			}
		}
		if count >= maxHouseholds {
			return Household{}, &Problem{409, "too_many", "That's the most households one account can have."}
		}
		id := randomID(9)
		h := &Household{ID: id, Label: n.Label, Dir: "households/" + id, Created: a.now().UnixMilli(), Encrypted: n.Encrypted}
		a.st.Households[id] = h
		a.st.Members = append(a.st.Members, member{Account: s.Account, Household: id, Owner: true, Key: n.Key, Joined: h.Created})
		return *h, nil
	}()
	if err != nil {
		return h, err
	}
	return h, a.save()
}

// change runs f with the caller's membership, then saves.
func (a *Accounts) change(s Session, hid string, ownerOnly bool, f func(m *member) error) error {
	err := func() error {
		a.mu.Lock()
		defer a.mu.Unlock()
		m, ok := a.membership(s.Account, hid)
		if !ok {
			return ErrDenied
		}
		if ownerOnly && !m.Owner {
			return errOwnerOnly
		}
		return f(m)
	}()
	if err != nil {
		return err
	}
	return a.save()
}

func (a *Accounts) Relabel(s Session, hid, label string) error {
	return a.change(s, hid, false, func(*member) error {
		if !isSealed(label) {
			return ErrBad
		}
		a.st.Households[hid].Label = label
		return nil
	})
}

// Claim says who a member is in the household's list of people.
func (a *Accounts) Claim(s Session, hid, person string) error {
	return a.change(s, hid, false, func(m *member) error {
		if person == "" || !isPerson(person) {
			return ErrBad
		}
		for _, o := range a.st.Members {
			if o.Household == hid && o.Account != s.Account && o.Person == person {
				return &Problem{409, "taken", "Someone else in this household is already that person."}
			}
		}
		m.Person = person
		return nil
	})
}

type MemberInfo struct {
	Account string `json:"account"`
	Email   string `json:"email"`
	Owner   bool   `json:"owner"`
	Person  string `json:"person"`
	Joined  int64  `json:"joined"`
	You     bool   `json:"you"`
}

type InviteInfo struct {
	ID      string `json:"id"`
	Person  string `json:"person"`
	Expires int64  `json:"expires"`
}

func (a *Accounts) Roster(s Session, hid string) (members []MemberInfo, invites []InviteInfo, err error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if _, ok := a.membership(s.Account, hid); !ok {
		return nil, nil, ErrDenied
	}
	invites = []InviteInfo{}
	for _, m := range a.st.Members {
		if m.Household == hid {
			members = append(members, MemberInfo{m.Account, a.st.Accounts[m.Account].Email, m.Owner, m.Person, m.Joined, m.Account == s.Account})
		}
	}
	for _, i := range a.st.Invites {
		if i.Household == hid && i.Expires > a.now().UnixMilli() {
			invites = append(invites, InviteInfo{i.ID, i.Person, i.Expires})
		}
	}
	slices.SortFunc(invites, func(x, y InviteInfo) int { return int((x.Expires - y.Expires) / 1000) })
	return members, invites, nil
}

// RemoveMember takes someone out, or lets them leave. The last owner has to stay, so a
// household is never left without one.
func (a *Accounts) RemoveMember(s Session, hid, acct string) error {
	return a.change(s, hid, acct != s.Account, func(*member) error {
		m, ok := a.membership(acct, hid)
		if !ok {
			return &Problem{404, "not_found", "They're not in this household."}
		}
		if m.Owner && a.owners(hid) == 1 {
			return &Problem{409, "last_owner", "Make someone else an owner first."}
		}
		a.st.Members = slices.DeleteFunc(a.st.Members, func(m member) bool { return m.Account == acct && m.Household == hid })
		for id, i := range a.st.Invites { // an invite they made shouldn't let them back in
			if i.Household == hid && i.By == acct {
				delete(a.st.Invites, id)
			}
		}
		return nil
	})
}

func (a *Accounts) owners(hid string) (n int) {
	for _, m := range a.st.Members {
		if m.Household == hid && m.Owner {
			n++
		}
	}
	return n
}

func (a *Accounts) SetOwner(s Session, hid, acct string, owner bool) error {
	return a.change(s, hid, true, func(*member) error {
		m, ok := a.membership(acct, hid)
		if !ok {
			return &Problem{404, "not_found", "They're not in this household."}
		}
		if !owner && m.Owner && a.owners(hid) == 1 {
			return &Problem{409, "last_owner", "A household needs at least one owner."}
		}
		m.Owner = owner
		return nil
	})
}
