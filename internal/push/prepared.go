package push

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"slices"
	"strconv"
	"time"

	"github.com/bxker/vesta/internal/account"
	"github.com/bxker/vesta/internal/reminder"
)

// Notices prepared on devices (web/app/notices.js), so that reminders can go out without the
// server reading them. The server keeps when each one goes out, to whom and how urgently; the
// rest is sealed with the household key. For now the server still sends its own, and each tick
// compares the two: the same moments, for the same people.

// Prepared is one notice, as a device sends it.
type Prepared struct {
	ID      string   `json:"id"`      // its name, which says nothing about it
	At      int64    `json:"at"`      // when, in ms
	To      []string `json:"to"`      // people in the household's list; "" is a device that is no one's; null is everyone
	Urgency string   `json:"urgency"` // high or normal
	Nudge   bool     `json:"nudge"`   // "open Vesta": the server has nothing like it to compare with
	Text    string   `json:"text"`    // sealed
}

type preparedSet struct {
	From    int64      `json:"from"`
	Until   int64      `json:"until"` // how far ahead they reach
	Updated int64      `json:"updated"`
	By      string     `json:"by"` // the account that sent them
	Notices []Prepared `json:"notices"`
}

// comparison is how a household's prepared notices matched what the server sent.
type comparison struct {
	Since      int64        `json:"since"`
	Same       int          `json:"same"`
	ServerOnly int          `json:"serverOnly"`
	PhoneOnly  int          `json:"phoneOnly"`
	Recent     []difference `json:"recent"` // the last few that didn't match, oldest first
}

type difference struct {
	At     int64  `json:"at"`
	Person string `json:"person"`
	Only   string `json:"only"` // "server" or "phone"
}

const (
	reachMost    = 70 * 24 * time.Hour
	noticesMost  = 5000
	sealedMost   = 8192
	recentMost   = 20
	sampleMost   = 3000 // a push message holds about 4 KB
	keyVersion   = 1    // household keys don't change yet
	NoticesLimit = 4 << 20
)

var (
	noticeID   = regexp.MustCompile(`^[A-Za-z0-9_-]{22}$`)
	sealedText = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)
)

// Prepare replaces a household's prepared notices.
func (p *Service) Prepare(hid, by string, raw []byte) error {
	var s preparedSet
	if err := json.Unmarshal(raw, &s); err != nil {
		return errors.New("not a set of notices")
	}
	switch {
	case s.Until <= s.From:
		return errors.New("until must come after from")
	case time.Duration(s.Until-s.From)*time.Millisecond > reachMost:
		return errors.New("notices reach too far ahead")
	case len(s.Notices) > noticesMost:
		return errors.New("too many notices")
	}
	seen := map[string]bool{}
	for _, n := range s.Notices {
		switch {
		case !noticeID.MatchString(n.ID) || seen[n.ID]:
			return errors.New("each notice needs its own name")
		case n.At < s.From || n.At > s.Until:
			return errors.New("a notice falls outside from and until")
		case n.Urgency != "high" && n.Urgency != "normal":
			return errors.New("urgency is high or normal")
		case len(n.Text) > sealedMost || !sealedText.MatchString(n.Text):
			return errors.New("a notice isn't sealed")
		case len(n.To) > 50:
			return errors.New("too many people")
		}
		for _, who := range n.To {
			if len(who) > 64 {
				return errors.New("a person's id is too long")
			}
		}
		seen[n.ID] = true
	}
	slices.SortFunc(s.Notices, func(a, b Prepared) int { return cmp.Compare(a.At, b.At) })
	s.By, s.Updated = by, time.Now().UnixMilli()
	p.mu.Lock()
	p.st.Prepared[hid] = &s
	p.mu.Unlock()
	p.file.Changed()
	return nil
}

// PreparedStatus says how far a household's prepared notices reach, and how they compared.
// zone is the server's time zone, which devices read times in.
func (p *Service) PreparedStatus(hid string) map[string]any {
	zone := time.Local.String()
	if zone == "Local" {
		zone = "" // TZ isn't set: devices can't prepare
	}
	out := map[string]any{"zone": zone, "count": 0}
	p.mu.Lock()
	defer p.mu.Unlock()
	if s := p.st.Prepared[hid]; s != nil {
		out["from"], out["until"], out["updated"], out["count"] = s.From, s.Until, s.Updated, len(s.Notices)
	}
	if c := p.st.Compared[hid]; c != nil {
		out["compare"] = c
	}
	return out
}

func (t target) gets(n Prepared) bool { return n.To == nil || slices.Contains(n.To, t.to.Person) }

type delivery struct {
	at     int64
	person string
}

// compare checks what the server sends in (from, now] against the household's prepared
// notices, if they cover all of it.
func (p *Service) compare(h account.Household, targets []target, due []reminder.Notice, from, now time.Time) {
	server, phone := map[delivery]bool{}, map[delivery]bool{}
	for _, n := range due {
		for _, d := range targets {
			if n.Lines == nil && !d.isFor(n.Who) || n.Lines != nil && !slices.ContainsFunc(n.Lines, func(l reminder.Line) bool { return d.isFor(l.Who) }) {
				continue
			}
			server[delivery{n.At.UnixMilli(), d.to.Person}] = true
		}
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	s := p.st.Prepared[h.ID]
	if s == nil || s.From > from.UnixMilli() || s.Until < now.UnixMilli() {
		return
	}
	for _, n := range s.Notices {
		if n.Nudge || n.At <= from.UnixMilli() || n.At > now.UnixMilli() {
			continue
		}
		for _, d := range targets {
			if d.gets(n) {
				phone[delivery{n.At, d.to.Person}] = true
			}
		}
	}
	c := p.st.Compared[h.ID]
	if c == nil {
		c = &comparison{Since: now.UnixMilli(), Recent: []difference{}}
		p.st.Compared[h.ID] = c
	}
	var diff []difference
	for d := range server {
		if phone[d] {
			c.Same++
		} else {
			c.ServerOnly++
			diff = append(diff, difference{d.at, d.person, "server"})
		}
	}
	for d := range phone {
		if !server[d] {
			c.PhoneOnly++
			diff = append(diff, difference{d.at, d.person, "phone"})
		}
	}
	slices.SortFunc(diff, func(a, b difference) int {
		return cmp.Or(cmp.Compare(a.At, b.At), cmp.Compare(a.Person, b.Person), cmp.Compare(a.Only, b.Only))
	})
	c.Recent = append(c.Recent, diff...)
	c.Recent = c.Recent[max(0, len(c.Recent)-recentMost):]
}

// sealedRef is a prepared notice inside a push message, for the device to open.
type sealedRef struct {
	H    string `json:"h"`
	V    int    `json:"v"`
	ID   string `json:"id"`
	Text string `json:"text"`
}

// sample finds the next notice prepared for this device, in any of its households.
func (p *Service) sample(d Device, now time.Time) *sealedRef {
	var best *sealedRef
	at := int64(0)
	for _, h := range p.homes.Accounts.All() {
		for _, t := range p.targets(h.ID, func(Prefs) bool { return true }) {
			if t.Endpoint != d.Endpoint {
				continue
			}
			p.mu.Lock()
			if s := p.st.Prepared[h.ID]; s != nil {
				for _, n := range s.Notices {
					if !n.Nudge && n.At > now.UnixMilli() && t.gets(n) && len(n.Text) <= sampleMost && (best == nil || n.At < at) {
						best, at = &sealedRef{h.ID, keyVersion, n.ID, n.Text}, n.At
					}
				}
			}
			p.mu.Unlock()
		}
	}
	return best
}

/* ---------- encrypted households: only what devices prepared ---------- */

// What a notification shows when the device can't open what it carries.
const (
	cantOpenTitle = "Vesta"
	cantOpenBody  = "You have a reminder. Open Vesta to see it."
)

// sendPrepared sends the household's prepared notices that fell due in (from, now].
func (p *Service) sendPrepared(ctx context.Context, h account.Household, targets []target, from, now time.Time) {
	p.mu.Lock()
	var due []Prepared
	if s := p.st.Prepared[h.ID]; s != nil {
		for _, n := range s.Notices {
			if n.At > from.UnixMilli() && n.At <= now.UnixMilli() {
				due = append(due, n)
			}
		}
	}
	p.mu.Unlock()
	for _, n := range due {
		key := scoped(h, "p:"+n.ID+":"+strconv.FormatInt(n.At, 10))
		p.mu.Lock()
		_, sent := p.st.Sent[key]
		p.st.Sent[key] = now.UnixMilli()
		p.mu.Unlock()
		if sent {
			continue
		}
		for _, d := range targets {
			if d.gets(n) {
				p.notify(ctx, h, d, message{Title: cantOpenTitle, Body: cantOpenBody, Tag: n.ID, URL: "/", Sealed: &sealedRef{h.ID, keyVersion, n.ID, n.Text}}, n.Urgency)
			}
		}
	}
}

var (
	errNotEncrypted = errors.New("this household isn't encrypted")
	errTooSoon      = errors.New("too soon")
)

const notifyEvery = 20 * time.Second

// Notify sends what a device says it changed, sealed, to the other members' devices that want
// changes by others. In a readable household the server works that out itself.
func (p *Service) Notify(h account.Household, by, id, text string) error {
	switch {
	case !h.Encrypted:
		return errNotEncrypted
	case !noticeID.MatchString(id) || len(text) > sampleMost || !sealedText.MatchString(text):
		return errors.New("not a sealed notice")
	}
	now, who := time.Now(), h.ID+"/"+by
	p.mu.Lock()
	last, ok := p.notified[who]
	if !ok || now.Sub(last) >= notifyEvery {
		p.notified[who] = now
	}
	p.mu.Unlock()
	if ok && now.Sub(last) < notifyEvery {
		return errTooSoon
	}
	m := message{Title: cantOpenTitle, Body: "Something changed. Open Vesta to see it.", Tag: id, URL: "/#activity", Sealed: &sealedRef{h.ID, keyVersion, id, text}}
	for _, d := range p.targets(h.ID, func(pr Prefs) bool { return pr.Changes }) {
		if d.to.Account != by {
			p.notify(context.Background(), h, d, m, "normal")
		}
	}
	return nil
}

// NotifyError says how a refused Notify should be answered: status and code.
func NotifyError(err error) (int, string) {
	switch {
	case errors.Is(err, errNotEncrypted):
		return 409, "not_encrypted"
	case errors.Is(err, errTooSoon):
		return 429, "too_soon"
	}
	return 400, "invalid_argument"
}
