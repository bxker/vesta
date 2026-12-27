package push_test

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/bxker/vesta/internal/testkit"
)

// A notice as a device sends it: when, to whom, and text only the household can read.
func notice(id string, at time.Time, to string) string {
	t := "null"
	if to != "*" {
		t = `["` + strings.Join(strings.Split(to, ","), `","`) + `"]`
	}
	return fmt.Sprintf(`{"id":"%s","at":%d,"to":%s,"urgency":"high","nudge":false,"text":"c2VhbGVk"}`, (id + strings.Repeat("x", 22))[:22], at.UnixMilli(), t)
}

func noticeSet(from, until time.Time, notices ...string) string {
	return fmt.Sprintf(`{"from":%d,"until":%d,"notices":[%s]}`, from.UnixMilli(), until.UnixMilli(), strings.Join(notices, ","))
}

type preparedStatus struct {
	Zone    string `json:"zone"`
	Until   int64  `json:"until"`
	Count   int    `json:"count"`
	Compare struct {
		Same, ServerOnly, PhoneOnly int
		Recent                      []struct {
			At     int64  `json:"at"`
			Person string `json:"person"`
			Only   string `json:"only"`
		} `json:"recent"`
	} `json:"compare"`
}

func status(f *testkit.Kit) preparedStatus {
	f.Helper()
	var s preparedStatus
	if err := json.Unmarshal([]byte(f.Want(200, f.Do("GET", f.API("notices"), "", ""))), &s); err != nil {
		f.Fatal(err)
	}
	return s
}

func TestPreparedNoticesAreKeptAndReplaced(t *testing.T) {
	testkit.InZone(t, "America/New_York")
	f, _, _ := pushSetup(t)
	from, until := testkit.At(t, "2027-01-04", "00:00"), testkit.At(t, "2027-03-05", "00:00")
	if s := status(f); s.Zone != "America/New_York" || s.Count != 0 {
		t.Error(s)
	}
	f.Want(200, f.Do("PUT", f.API("notices"), testkit.JSON, noticeSet(from, until, notice("a", from.Add(time.Hour), "ana,"), notice("b", from.Add(2*time.Hour), "*"))))
	if s := status(f); s.Count != 2 || s.Until != until.UnixMilli() {
		t.Error(s)
	}
	f.Want(200, f.Do("PUT", f.API("notices"), testkit.JSON, noticeSet(from, until, notice("c", from.Add(time.Hour), "ben"))))
	if s := status(f); s.Count != 1 {
		t.Error("not replaced:", s)
	}
	for name, body := range map[string]string{
		"too far ahead": noticeSet(from, from.AddDate(0, 0, 80)),
		"backwards":     noticeSet(until, from),
		"outside":       noticeSet(from, until, notice("a", until.Add(time.Minute), "*")),
		"bad name":      noticeSet(from, until, strings.Replace(notice("a", from.Add(time.Hour), "*"), `"id":"a`, `"id":"/`, 1)),
		"same name":     noticeSet(from, until, notice("a", from.Add(time.Hour), "*"), notice("a", from.Add(2*time.Hour), "*")),
		"not sealed":    noticeSet(from, until, strings.Replace(notice("a", from.Add(time.Hour), "*"), "c2VhbGVk", "Dentist at 3pm!", 1)),
		"no urgency":    noticeSet(from, until, strings.Replace(notice("a", from.Add(time.Hour), "*"), "high", "now", 1)),
	} {
		if w := f.Do("PUT", f.API("notices"), testkit.JSON, body); w.Code != 400 {
			t.Errorf("%s: %d %s", name, w.Code, w.Body)
		}
	}
	if s := status(f); s.Count != 1 {
		t.Error("a refused set changed what was kept:", s)
	}
	// Someone else's household: as for its documents.
	f.As(f.Join("cy@example.com", "cy"), func() {
		f.Want(200, f.Do("GET", f.API("notices"), "", ""))
	})
	f.As("", func() { f.Want(401, f.Do("GET", f.API("notices"), "", "")) })
}

// Until devices' notices are sent, the server checks them against its own: same moment, same people.
func TestPreparedNoticesAreComparedWithTheServers(t *testing.T) {
	testkit.InZone(t, "America/New_York")
	f, o, phones := pushSetup(t)
	f.Do("PUT", f.API("doc?path=items/e"), testkit.JSON, `{"type":"event","title":"Dentist","date":"2027-01-04","start":"15:00","alert":"30","who":["ana"]}`)
	f.Do("PUT", f.API("doc?path=items/t"), testkit.JSON, `{"type":"task","title":"Call plumber","due":"2027-01-04","who":["ben"]}`)
	f.Do("PUT", f.API("doc?path=items/u"), testkit.JSON, `{"type":"task","title":"Bins","due":"2027-01-04","who":[]}`)
	day, at := "2027-01-04", func(c string) time.Time { return testkit.At(t, "2027-01-04", c) }
	tick := func(clock string) { f.Push.Tick(context.Background(), at(clock)); o.take(t, phones) }

	tick("07:00") // nothing prepared yet: nothing compared
	if s := status(f); s.Compare.Same+s.Compare.ServerOnly+s.Compare.PhoneOnly != 0 {
		t.Error(s)
	}
	f.Want(200, f.Do("PUT", f.API("notices"), testkit.JSON, noticeSet(at("00:00"), at("00:00").AddDate(0, 0, 60),
		notice("am-ana", at("08:00"), "ana"), notice("am-ben", at("08:00"), "ben"), notice("am-none", at("08:00"), ""),
		notice("dentist", at("14:30"), "ana,"),
		strings.Replace(notice("nudge", at("16:00"), "*"), `"nudge":false`, `"nudge":true`, 1))))
	tick("08:00")
	tick("14:30")
	tick("16:00")
	s := status(f).Compare
	if s.Same != 3 || s.ServerOnly != 0 || s.PhoneOnly != 0 {
		t.Errorf("%s: %+v", day, s)
	}

	// The next day: the server reminds Ben of a late task, the device forgot it and adds one at 9.
	f.Want(200, f.Do("PUT", f.API("notices"), testkit.JSON, noticeSet(at("00:00"), at("00:00").AddDate(0, 0, 60),
		notice("am-ana", at("08:00").AddDate(0, 0, 1), "ana"), notice("extra", at("09:00").AddDate(0, 0, 1), "*"))))
	f.Push.Tick(context.Background(), at("08:00").AddDate(0, 0, 1))
	f.Push.Tick(context.Background(), at("09:00").AddDate(0, 0, 1))
	o.take(t, phones)
	s = status(f).Compare
	if s.Same != 4 || s.ServerOnly != 1 || s.PhoneOnly != 2 || len(s.Recent) != 3 {
		t.Errorf("%+v", s)
	}
	if r := s.Recent[0]; r.At != at("08:00").AddDate(0, 0, 1).UnixMilli() || r.Person != "ben" || r.Only != "server" {
		t.Errorf("%+v", r)
	}
}

// The test notification brings the next notice prepared for that device, to check it opens there.
func TestTheTestBringsAPreparedNotice(t *testing.T) {
	f, o, phones := pushSetup(t)
	now := time.Now()
	f.Want(200, f.Do("PUT", f.API("notices"), testkit.JSON, noticeSet(now.Add(-time.Hour), now.AddDate(0, 0, 60),
		notice("past", now.Add(-time.Minute), "*"), notice("bens", now.Add(time.Hour), "ben"),
		strings.Replace(notice("nudge", now.Add(90*time.Minute), "*"), `"nudge":false`, `"nudge":true`, 1),
		notice("anas", now.Add(2*time.Hour), "ana,"))))
	f.Want(200, f.Do("POST", "/api/push/test", testkit.JSON, `{"endpoint":"https://web.push.apple.com/ana"}`))
	var m struct {
		Sealed struct{ H, ID, Text string } `json:"sealed"`
	}
	if err := json.Unmarshal([]byte(phones["ana"].open(t, o.sent[0].body)), &m); err != nil {
		t.Fatal(err)
	}
	if m.Sealed.H != f.HID || !strings.HasPrefix(m.Sealed.ID, "anasxx") || m.Sealed.Text != "c2VhbGVk" {
		t.Errorf("%+v", m.Sealed)
	}
}

// sealedOut lists what was sent since the last call, as "device: which notice".
func (o *outbox) sealedOut(t *testing.T, phones map[string]phone) []string {
	o.mu.Lock()
	defer o.mu.Unlock()
	var out []string
	for _, s := range o.sent {
		name := strings.TrimPrefix(s.req.URL.Path, "/")
		var m struct {
			Title, Body string
			Sealed      struct{ ID string }
		}
		if err := json.Unmarshal([]byte(phones[name].open(t, s.body)), &m); err != nil {
			t.Fatal(err)
		}
		if m.Title != "Vesta" || m.Body == "" {
			t.Errorf("what shows if it can't be opened: %q / %q", m.Title, m.Body)
		}
		out = append(out, name+": "+strings.TrimRight(m.Sealed.ID, "x"))
	}
	o.sent = nil
	return out
}

// An encrypted household's reminders are the ones its devices prepared, and only those.
func TestEncryptedHouseholdsGetTheDevicesNotices(t *testing.T) {
	testkit.InZone(t, "America/New_York")
	f, o, phones := pushSetupIn(t, true)
	at := func(c string) time.Time { return testkit.At(t, "2027-01-04", c) }
	f.Want(200, f.Do("PUT", f.API("notices"), testkit.JSON, noticeSet(at("00:00"), at("00:00").AddDate(0, 0, 60),
		notice("ambens", at("08:00"), "ben"), notice("amanas", at("08:00"), "ana"),
		notice("dentist", at("14:30"), "ana,"),
		strings.Replace(notice("nudge", at("18:00"), "*"), `"nudge":false`, `"nudge":true`, 1))))
	tick := func(c string) []string { f.Push.Tick(context.Background(), at(c)); return o.sealedOut(t, phones) }
	testkit.Equal(t, tick("07:59"))
	got := tick("08:00")
	slices.Sort(got)
	testkit.Equal(t, got, "ana: amanas", "ben: ambens")
	testkit.Equal(t, tick("08:00"))
	testkit.Equal(t, tick("14:30"), "ana: dentist")
	f.Push.Forget(false) // as if the state were lost: what was sent is still known
	testkit.Equal(t, tick("14:31"))
	got = tick("18:00")
	slices.Sort(got)
	testkit.Equal(t, got, "ana: nudge", "ben: nudge")
}

// In an encrypted household the device that made a change says what it was, sealed.
func TestDevicesSendChangesByOthers(t *testing.T) {
	f, o, phones := pushSetupIn(t, true)
	body := `{"id":"` + strings.Repeat("c", 22) + `","text":"c2VhbGVk"}`
	f.Want(200, f.Do("POST", f.API("notify"), testkit.JSON, body))
	testkit.Equal(t, o.sealedOut(t, phones), "ben: "+strings.Repeat("c", 22))
	f.Want(429, f.Do("POST", f.API("notify"), testkit.JSON, body))
	f.Want(400, f.Do("POST", f.API("notify"), testkit.JSON, `{"id":"`+strings.Repeat("c", 22)+`","text":"Ana added milk"}`))
	for _, h := range f.Accounts.All() { // readable: the server says it itself
		if !h.Encrypted {
			f.HID = h.ID
		}
	}
	f.Want(409, f.Do("POST", f.API("notify"), testkit.JSON, body))
}
