// Package reminder works out what is due when, from the items of one household.
package reminder

import (
	"fmt"
	"math"
	"strconv"
	"time"

	"github.com/bxker/vesta/internal/store"
)

/* ---------- local dates: "2027-01-04" and "15:00", in the server's time zone (TZ) ---------- */

const dayFormat = "2006-01-02"

func at(day, clock string) (time.Time, bool) {
	t, err := time.ParseInLocation(dayFormat+" 15:04", day+" "+clock, time.Local)
	return t, err == nil
}

func diffDays(a, b string) (int, bool) {
	x, e1 := time.Parse(dayFormat, a)
	y, e2 := time.Parse(dayFormat, b)
	return int(x.Sub(y).Hours() / 24), e1 == nil && e2 == nil
}

func clock12(s string) string {
	t, err := time.Parse("15:04", s)
	if err != nil {
		return s
	}
	if t.Minute() == 0 {
		return t.Format("3pm")
	}
	return t.Format("3:04pm")
}

func money(cents float64) string {
	n := int64(math.Round(cents))
	sign := ""
	if n < 0 {
		sign, n = "-", -n
	}
	whole := strconv.FormatInt(n/100, 10)
	for i := len(whole) - 3; i > 0; i -= 3 {
		whole = whole[:i] + "," + whole[i:]
	}
	return fmt.Sprintf("$%s%s.%02d", sign, whole, n%100)
}

// eventOn: does the event fall on this day? Same rules as eventOn in web/app/core.js.
func eventOn(e store.Item, day string) bool {
	date, until := e.Str("date"), e.Str("until")
	if date == "" {
		return false
	}
	if date == day {
		return true
	}
	if day < date || (until != "" && day > until) || len(date) != len(dayFormat) {
		return false
	}
	switch e.Str("repeat") {
	case "weekly":
		n, ok := diffDays(day, date)
		return ok && n%7 == 0
	case "biweekly":
		n, ok := diffDays(day, date)
		return ok && n%14 == 0
	case "monthly":
		return day[8:] == date[8:]
	case "semiannual":
		start, err := time.Parse(dayFormat, date)
		target, targetErr := time.Parse(dayFormat, day)
		if err != nil || targetErr != nil || (target.Month()-start.Month())%6 != 0 {
			return false
		}
		last := time.Date(target.Year(), target.Month()+1, 0, 0, 0, 0, 0, time.UTC)
		return target.Day() == min(start.Day(), last.Day())
	case "yearly":
		return day[5:] == date[5:]
	}
	return false
}

/* ---------- what is due between two moments ---------- */

type Line struct {
	Who  []string
	Text string
}

// Notice is one reminder. An empty who means everyone. The morning summary has lines
// instead of a title and body, because each device gets only its person's.
type Notice struct {
	Key, Title, Body, Tag, URL string
	Who                        []string
	At                         time.Time
	Lines                      []Line
}

// Due lists what falls after from, up to and including to.
func Due(items []store.Item, from, to time.Time) []Notice {
	var out []Notice
	within := func(t time.Time) bool { return t.After(from) && !t.After(to) }
	var days []string
	last := to.In(time.Local).AddDate(0, 0, 1).Format(dayFormat)
	for d := from.In(time.Local).AddDate(0, 0, -1); ; d = d.AddDate(0, 0, 1) {
		day := d.Format(dayFormat)
		if day > last {
			break
		}
		days = append(days, day)
	}
	for _, r := range items {
		id := r.Str("id")
		switch {
		case r.Str("type") == "event" && r.Set("start") && r.Str("alert") != "none":
			start := r.Str("start")
			mins := 10.0
			if a, given := r["alert"]; given && a != nil && a != "" {
				var ok bool
				if mins, ok = r.Num("alert"); !ok {
					continue
				}
			}
			for _, day := range days {
				if !eventOn(r, day) {
					continue
				}
				t, ok := at(day, start)
				t = t.Add(-time.Duration(mins * float64(time.Minute)))
				if !ok || !within(t) {
					continue
				}
				body := "At " + clock12(start)
				if mins == 0 {
					body = "Now"
				} else if mins >= 1440 {
					body = "Tomorrow at " + clock12(start)
				}
				if where := r.Str("where"); where != "" {
					body += " · " + where
				}
				out = append(out, Notice{Key: "ev:" + id + ":" + day, At: t, Who: r.Who(), Tag: "ev-" + id, Title: r.Str("title"), Body: body, URL: "/#calendar"})
			}
		case r.Str("type") == "task" && !r.Set("done") && r.Set("due") && r.Set("time"):
			if t, ok := at(r.Str("due"), r.Str("time")); ok && within(t) {
				out = append(out, Notice{Key: "tk:" + id + ":" + r.Str("due") + "T" + r.Str("time"), At: t, Who: r.Who(), Tag: "tk-" + id, Title: "To do: " + r.Str("title"), Body: "Due now", URL: "/#tasks"})
			}
		}
	}
	// The morning summary, at 8:00.
	for _, day := range days {
		t, _ := at(day, "08:00")
		if !within(t) {
			continue
		}
		var lines []Line
		for _, r := range items {
			title := r.Str("title")
			switch r.Str("type") {
			case "event":
				if r.Set("start") || r.Str("alert") == "none" || !eventOn(r, day) {
					continue
				}
			case "task":
				if r.Set("done") || !r.Set("due") || r.Set("time") || r.Str("due") > day {
					continue
				}
				if r.Str("due") < day {
					title += " (late)"
				}
			case "bill":
				if r.Set("paidFor") || r.Set("autopay") || r.Str("due") != day {
					continue
				}
				title = "Pay " + title
				if r.Set("amount") {
					cents, _ := r.Num("amount")
					title += " " + money(cents)
				}
			case "routine":
				if !r.Set("next") || r.Str("next") > day {
					continue
				}
			default:
				continue
			}
			lines = append(lines, Line{r.Who(), title})
		}
		if len(lines) > 0 {
			out = append(out, Notice{Key: "am:" + day, At: t, Lines: lines, Tag: "today", URL: "/#today"})
		}
	}
	return out
}
