package reminder

import (
	"encoding/json"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/bxker/vesta/internal/store"
)

func equal(t *testing.T, got []string, want ...string) {
	t.Helper()
	if strings.Join(got, "\n--\n") != strings.Join(want, "\n--\n") {
		t.Errorf("got  %q\nwant %q", got, want)
	}
}

func inZone(t *testing.T, name string) {
	loc, err := time.LoadLocation(name)
	if err != nil {
		t.Fatal(err)
	}
	old := time.Local
	time.Local = loc
	t.Cleanup(func() { time.Local = old })
}

func moment(t *testing.T, day, clock string) time.Time {
	m, ok := at(day, clock)
	if !ok {
		t.Fatal("bad time", day, clock)
	}
	return m
}

// dueOn lists what falls in (from, to] on one day, as "title / body" or summary lines.

func dueOn(t *testing.T, docs, day, from, to string) []string {
	t.Helper()
	var items []store.Item
	if err := json.Unmarshal([]byte(docs), &items); err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, n := range Due(items, moment(t, day, from), moment(t, day, to)) {
		if n.Lines == nil {
			out = append(out, n.Title+" / "+n.Body)
		}
		for _, l := range n.Lines {
			out = append(out, "8am: "+l.Text)
		}
	}
	return out
}

func TestTimedReminders(t *testing.T) {
	inZone(t, "America/New_York")
	docs := `[
	 {"id":"a","type":"event","title":"Dentist","date":"2027-01-04","start":"15:00","alert":"30"},
	 {"id":"b","type":"event","title":"Gym","date":"2026-12-28","start":"07:00","repeat":"weekly","alert":""},
	 {"id":"c","type":"event","title":"Quiet","date":"2027-01-04","start":"09:00","alert":"none"},
	 {"id":"d","type":"event","title":"Flight","date":"2027-01-05","start":"12:05","alert":1440},
	 {"id":"e","type":"event","title":"Odd","date":"2027-01-04","start":"soon","alert":"x"},
	 {"id":"f","type":"task","title":"Bins","due":"2027-01-04","time":"19:00"},
	 {"id":"g","type":"task","title":"Done","due":"2027-01-04","time":"19:00","done":true}]`
	equal(t, dueOn(t, docs, "2027-01-04", "14:29", "14:30"), "Dentist / At 3pm")
	equal(t, dueOn(t, docs, "2027-01-04", "14:30", "14:31"))
	equal(t, dueOn(t, docs, "2027-01-04", "06:49", "06:50"), "Gym / At 7am")
	equal(t, dueOn(t, docs, "2027-01-04", "08:49", "09:00"))
	equal(t, dueOn(t, docs, "2027-01-04", "12:04", "12:05"), "Flight / Tomorrow at 12:05pm")
	equal(t, dueOn(t, docs, "2027-01-04", "18:59", "19:00"), "To do: Bins / Due now")
}

func TestMorningSummary(t *testing.T) {
	inZone(t, "America/New_York")
	docs := `[
	 {"id":"1","type":"task","title":"Call plumber","due":"2027-01-04"},
	 {"id":"2","type":"task","title":"Old one","due":"2027-01-01"},
	 {"id":"3","type":"task","title":"Done already","due":"2027-01-04","done":true},
	 {"id":"4","type":"bill","title":"Water","due":"2027-01-04","amount":4250,"paidFor":false},
	 {"id":"5","type":"bill","title":"Loan","due":"2027-01-04","amount":1,"autopay":true},
	 {"id":"6","type":"routine","title":"Change filter","next":"2027-01-03"},
	 {"id":"7","type":"event","title":"Bin day","date":"2027-01-04"},
	 {"id":"8","type":"task","title":"Later","due":"2027-01-05"}]`
	equal(t, dueOn(t, docs, "2027-01-04", "07:59", "08:00"), "8am: Call plumber", "8am: Old one (late)", "8am: Pay Water $42.50", "8am: Change filter", "8am: Bin day")
	equal(t, dueOn(t, docs, "2027-01-04", "08:00", "08:30"))
}

func TestRepeats(t *testing.T) {
	for _, c := range []struct {
		repeat, date, until string
		on, off             []string
	}{
		{"", "2027-01-04", "", []string{"2027-01-04"}, []string{"2027-01-11"}},
		{"weekly", "2027-01-04", "2027-01-18", []string{"2027-01-11", "2027-01-18"}, []string{"2027-01-05", "2026-12-28", "2027-01-25"}},
		{"biweekly", "2027-01-04", "", []string{"2027-01-18", "2027-03-15"}, []string{"2027-01-11"}},
		{"monthly", "2027-01-31", "", []string{"2027-03-31"}, []string{"2027-02-28"}},
		{"semiannual", "2027-08-31", "2029-02-28", []string{"2028-02-29", "2028-08-31", "2029-02-28"}, []string{"2027-02-28", "2027-11-30", "2028-02-28", "2028-03-01", "2029-08-31"}},
		{"semiannual", "2027-02-14", "", []string{"2027-08-14"}, []string{"2027-08-15"}},
		{"yearly", "2024-02-29", "", []string{"2028-02-29"}, []string{"2027-02-28", "2027-03-01"}},
		{"weekly", "nonsense!!", "", nil, []string{"2027-01-04"}},
	} {
		e := store.Item{"date": c.date, "repeat": c.repeat, "until": c.until}
		for _, d := range slices.Concat(c.on, c.off) {
			if got, want := eventOn(e, d), slices.Contains(c.on, d); got != want {
				t.Errorf("%s from %s on %s: %v", c.repeat, c.date, d, got)
			}
		}
	}
}

func TestMoney(t *testing.T) {
	for cents, want := range map[float64]string{0: "$0.00", 5: "$0.05", 4250: "$42.50", 123456789: "$1,234,567.89", 100000: "$1,000.00"} {
		if got := money(cents); got != want {
			t.Errorf("%v: %s", cents, got)
		}
	}
}

// The cases in testdata/due.json are checked here and by web/test/notices.test.js, so the
// server and devices agree on what falls due when.
type sharedCase struct {
	From string       `json:"from"`
	To   string       `json:"to"`
	Want []sharedWant `json:"want"`
}

type sharedWant struct {
	Key   string       `json:"key"`
	At    string       `json:"at"` // RFC 3339, in the zone
	Who   []string     `json:"who"`
	Title string       `json:"title,omitempty"`
	Body  string       `json:"body,omitempty"`
	Tag   string       `json:"tag"`
	URL   string       `json:"url"`
	Lines []sharedLine `json:"lines,omitempty"`
}

type sharedLine struct {
	Who  []string `json:"who"`
	Text string   `json:"text"`
}

func TestSharedCases(t *testing.T) {
	raw, err := os.ReadFile("testdata/due.json")
	if err != nil {
		t.Fatal(err)
	}
	var f struct {
		About string       `json:"about"`
		Zone  string       `json:"zone"`
		Items []store.Item `json:"items"`
		Cases []sharedCase `json:"cases"`
	}
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	inZone(t, f.Zone)
	for i, c := range f.Cases {
		from, to := strings.Fields(c.From), strings.Fields(c.To)
		got := []sharedWant{}
		for _, n := range Due(f.Items, moment(t, from[0], from[1]), moment(t, to[0], to[1])) {
			w := sharedWant{Key: n.Key, At: n.At.Format(time.RFC3339), Who: orEmpty(n.Who), Title: n.Title, Body: n.Body, Tag: n.Tag, URL: n.URL}
			for _, l := range n.Lines {
				w.Lines = append(w.Lines, sharedLine{orEmpty(l.Who), l.Text})
			}
			got = append(got, w)
		}
		if os.Getenv("UPDATE") != "" {
			f.Cases[i].Want = got
			continue
		}
		g, _ := json.Marshal(got)
		w, _ := json.Marshal(c.Want)
		if string(g) != string(w) {
			t.Errorf("%s to %s:\ngot  %s\nwant %s", c.From, c.To, g, w)
		}
	}
	if os.Getenv("UPDATE") != "" {
		out, _ := json.MarshalIndent(f, "", "  ")
		if err := os.WriteFile("testdata/due.json", append(out, '\n'), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func orEmpty(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}
