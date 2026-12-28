// Reminders prepared on a device, so the server can send them without reading them. What falls
// due when is the server's reminder.Due (internal/reminder), rule for rule: both are checked
// against internal/reminder/testdata/due.json. Times are read in the server's time zone, which is
// the household's, wherever the device is.
'use strict';
const Notices = (() => {
  const DAY = 86400000;

  /* ---------- local dates and times, read the way Go's time package reads them ---------- */

  // One zone's wall clock. at() is Go's time.ParseInLocation("2006-01-02 15:04"), including its
  // choice for times that happen twice or not at all when the clocks change.
  function zoned(zone) {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const parts = ms => { const p = {}; for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value; return p; };
    const offset = ms => { const p = parts(ms); return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000; };
    function at(day, clock) {
      const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day), c = /^(\d{1,2}):(\d{2})$/.exec(clock);
      if (!d || !c || !validDay(day) || +c[1] > 23 || +c[2] > 59) return null;
      const wall = Date.UTC(+d[1], d[2] - 1, +d[3], +c[1], +c[2]);
      let off = offset(wall);
      if (off !== 0) { const o2 = offset(wall - off); if (o2 !== off) off = o2; }
      return wall - off;
    }
    const day = ms => { const p = parts(ms); return `${p.year}-${p.month}-${p.day}`; };
    return { at, day };
  }
  function validDay(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s)); if (!m) return false;
    const t = new Date(Date.UTC(+m[1], m[2] - 1, +m[3]));
    return t.getUTCFullYear() === +m[1] && t.getUTCMonth() === m[2] - 1 && t.getUTCDate() === +m[3];
  }
  const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
  const diffDays = (a, b) => validDay(a) && validDay(b) ? Math.trunc((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / DAY) : null;

  /* ---------- items, read leniently like store.Item ---------- */

  const str = (r, k) => typeof r[k] === 'string' ? r[k] : typeof r[k] === 'number' ? String(r[k]) : '';
  const set = (r, k) => { const v = r[k]; return v == null ? false : typeof v === 'boolean' ? v : typeof v === 'string' ? v !== '' : typeof v === 'number' ? v !== 0 && !Number.isNaN(v) : true; };
  function num(r, k) {
    const v = r[k];
    if (typeof v === 'number') return v;
    if (typeof v === 'string') { const t = v.trim(), n = t === '' ? NaN : Number(t); return Number.isFinite(n) ? n : null; }
    return null;
  }
  const who = r => Array.isArray(r.who) ? r.who.filter(x => typeof x === 'string') : [];

  // eventOn in internal/reminder (core.js has the app's own, for showing the calendar).
  function eventOn(e, day) {
    const date = str(e, 'date'), until = str(e, 'until');
    if (date === '') return false;
    if (date === day) return true;
    if (day < date || (until !== '' && day > until) || date.length !== 10) return false;
    switch (str(e, 'repeat')) {
      case 'weekly': { const n = diffDays(day, date); return n !== null && n % 7 === 0; }
      case 'biweekly': { const n = diffDays(day, date); return n !== null && n % 14 === 0; }
      case 'monthly': return day.slice(8) === date.slice(8);
      case 'semiannual': {
        const month = Number(day.slice(5, 7));
        if (!validDay(date) || (month - Number(date.slice(5, 7))) % 6 !== 0) return false;
        const last = new Date(Date.UTC(+day.slice(0, 4), month, 0)).getUTCDate();
        return +day.slice(8) === Math.min(+date.slice(8), last);
      }
      case 'yearly': return day.slice(5) === date.slice(5);
    }
    return false;
  }
  function clock12(s) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(s);
    if (!m || +m[1] > 23 || +m[2] > 59) return s;
    const h = +m[1] % 12 || 12, pm = +m[1] >= 12 ? 'pm' : 'am';
    return +m[2] === 0 ? h + pm : h + ':' + m[2] + pm;
  }
  function money(cents) {
    let n = Math.sign(cents) * Math.round(Math.abs(cents)); // Go's math.Round: halves away from zero
    const sign = n < 0 ? '-' : ''; n = Math.abs(n);
    const whole = String(Math.trunc(n / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return '$' + sign + whole + '.' + String(n % 100).padStart(2, '0');
  }

  /* ---------- what is due between two moments: reminder.Due ---------- */

  // items in the order the server keeps them: by id (byId).
  function due(items, zone, from, to) {
    const z = zoned(zone), out = [], within = t => t > from && t <= to;
    const days = [], last = addDays(z.day(to), 1);
    for (let d = addDays(z.day(from), -1); d <= last; d = addDays(d, 1)) days.push(d);
    for (const r of items) {
      const id = str(r, 'id');
      if (str(r, 'type') === 'event' && set(r, 'start') && str(r, 'alert') !== 'none') {
        const start = str(r, 'start');
        let mins = 10;
        if ('alert' in r && r.alert != null && r.alert !== '') { mins = num(r, 'alert'); if (mins === null) continue; }
        const ahead = Math.trunc(mins * 60e9); // nanoseconds, as Go's time.Duration
        for (const day of days) {
          if (!eventOn(r, day)) continue;
          const s = z.at(day, start);
          if (s === null) continue;
          const t = s + Math.floor(-ahead / 1e6);
          if (!within(t)) continue;
          let body = 'At ' + clock12(start);
          if (mins === 0) body = 'Now'; else if (mins >= 1440) body = 'Tomorrow at ' + clock12(start);
          const where = str(r, 'where'); if (where !== '') body += ' · ' + where;
          out.push({ key: 'ev:' + id + ':' + day, at: t, who: who(r), title: str(r, 'title'), body, tag: 'ev-' + id, url: '/#calendar' });
        }
      } else if (str(r, 'type') === 'task' && !set(r, 'done') && set(r, 'due') && set(r, 'time')) {
        const t = z.at(str(r, 'due'), str(r, 'time'));
        if (t !== null && within(t)) out.push({ key: 'tk:' + id + ':' + str(r, 'due') + 'T' + str(r, 'time'), at: t, who: who(r), title: 'To do: ' + str(r, 'title'), body: 'Due now', tag: 'tk-' + id, url: '/#tasks' });
      }
    }
    for (const day of days) {
      const t = z.at(day, '08:00');
      if (t === null || !within(t)) continue;
      const lines = [];
      for (const r of items) {
        let title = str(r, 'title');
        switch (str(r, 'type')) {
          case 'event': if (set(r, 'start') || str(r, 'alert') === 'none' || !eventOn(r, day)) continue; break;
          case 'task':
            if (set(r, 'done') || !set(r, 'due') || set(r, 'time') || str(r, 'due') > day) continue;
            if (str(r, 'due') < day) title += ' (late)';
            break;
          case 'bill':
            if (set(r, 'paidFor') || set(r, 'autopay') || str(r, 'due') !== day) continue;
            title = 'Pay ' + title;
            if (set(r, 'amount')) title += ' ' + money(num(r, 'amount') ?? 0);
            break;
          case 'routine': if (!set(r, 'next') || str(r, 'next') > day) continue; break;
          default: continue;
        }
        lines.push({ who: who(r), text: title });
      }
      if (lines.length) out.push({ key: 'am:' + day, at: t, who: [], title: '', body: '', tag: 'today', url: '/#today', lines });
    }
    return out;
  }

  /* ---------- who gets what: the server's push.remind ---------- */

  const listed = (lines, most) => lines.length <= most ? lines.join('\n') : lines.slice(0, most).join('\n') + `\n+${lines.length - most} more`;
  const summary = (lines, n) => ({ title: n > 1 ? `Today: ${n} things` : 'Today', body: listed(lines, 6), tag: 'today', url: '/#today' });

  // Each notice says when, and to whom: "to" lists people, "" being a device that belongs to
  // no one in the list, or is null for everyone. The rest is only for the household.
  function plan(items, people, zone, from, until) {
    const out = [];
    for (const n of due(items, zone, from, until)) {
      if (!n.lines) { out.push({ key: n.key, at: n.at, to: n.who.length ? [...n.who, ''] : null, urgency: 'high', msg: { title: n.title, body: n.body, tag: n.tag, url: n.url } }); continue; }
      for (const p of people) {
        const mine = n.lines.filter(l => !l.who.length || l.who.includes(p)).map(l => l.text);
        if (mine.length) out.push({ key: n.key + ':' + p, at: n.at, to: [p], urgency: 'normal', msg: summary(mine, mine.length) });
      }
      out.push({ key: n.key + ':', at: n.at, to: [''], urgency: 'normal', msg: summary(n.lines.map(l => l.text), n.lines.length) });
    }
    // If no device opens Vesta for a long while, the reminders run out: say so a week before.
    const z = zoned(zone), last = z.day(until), at = z.at(addDays(last, -7), '18:00');
    if (at !== null && at > from) out.push({ key: 'nudge', at, to: null, urgency: 'normal', nudge: true, msg: { title: 'Vesta', body: `Open Vesta to keep reminders coming. They’re ready until ${new Date(until - 1).toLocaleDateString('en-US', { timeZone: zone, month: 'short', day: 'numeric' })}.`, tag: 'nudge', url: '/' } });
    return out;
  }

  // What the server keeps: when, to whom and how urgent, a name that says nothing, and the rest sealed.
  const seal = (vault, planned) => Promise.all(planned.map(async n => ({ id: await vault.name('notice:' + n.key), at: n.at, to: n.to, urgency: n.urgency, nudge: !!n.nudge, text: await vault.sealNotice(await vault.name('notice:' + n.key), n.msg) })));

  const byId = items => [...items].sort((a, b) => str(a, 'id') < str(b, 'id') ? -1 : str(a, 'id') > str(b, 'id') ? 1 : 0);

  return { zoned, due, plan, seal, byId };
})();
