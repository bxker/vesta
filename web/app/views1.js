'use strict';
/* ================= shell ================= */
const NAV = [
 ['', [['today', 'Today', 'today'], ['calendar', 'Calendar', 'cal'], ['tasks', 'Tasks', 'task'], ['lists', 'Lists', 'list']]],
 ['Household', [['house', 'Home', 'home'], ['meals', 'Meals', 'meal'], ['money', 'Bills', 'bill']]],
 ['Planning', [['projects', 'Projects', 'folder'], ['goals', 'Goals', 'goal'], ['pages', 'Notes', 'page']]]
];
// Views keep references to the original records so completion, undo and history
// always use the owning feature's actions.
function datedWork(include = forF) {
 const t = today();
 const entries = [];
 for (const r of R.values()) {
  const k = r.type;
  if (!['task', 'routine', 'bill', 'goal'].includes(k) || !include(r)) continue;
  if (k === 'task' && !r.done) {
   const late = taskLate(r), waiting = !late && waitState(r) === 'waiting';
   entries.push({ k, r, due: waitLate(r) ? r.waitDue : r.due, late, waiting });
  } else if (k === 'routine') entries.push({ k, r, due: r.next, late: routineLate(r) });
  else if (k === 'bill' && !r.paidFor) entries.push({ k, r, due: r.due, late: billLate(r) });
  else if (k === 'goal' && !r.cadence && r.status !== 'Done') entries.push({ k, r, due: r.due, late: !!r.due && r.due < t });
 }
 return entries;
}
const byDeadline = (a, b) => (a.due || '9').localeCompare(b.due || '9') || (a.r.time || '99').localeCompare(b.r.time || '99');
function counts() {
 const t = today(), work = datedWork();
 const count = xs => [xs.filter(x => x.late).length, xs.filter(x => !x.late && x.due === t).length];
 return { tasks: count(work), house: count(work.filter(x => x.k === 'routine')), money: count(work.filter(x => x.k === 'bill')) };
}
function cntHtml(c) { if (!c) return ''; const [late, due] = c; return late ? `<span class="cnt" aria-label="${late} late">${late}</span>` : due ? `<span class="cnt soft" aria-label="${due} due today">${due}</span>` : ''; }
// Preserve existing links while grouping trips and reviews under their parent destinations.
const navOn = k => {
 if (k === 'chores') return U.view === 'house';
 if (k === 'atlas') return (U.view === 'projects' || U.view === 'trips') && U.planFilter === 'atlas';
 if (k === 'house') return U.view === 'house';
 if (k === 'projects') return (U.view === 'projects' || U.view === 'trips') && U.planFilter !== 'atlas';
 return (U.view === 'trips' ? 'projects' : U.view === 'reset' ? 'today' : U.view) === k;
};
const PRIMARY = [['today', 'Today', 'today'], ['calendar', 'Calendar', 'cal'], ['tasks', 'Tasks', 'task'], ['chores', 'Chores', 'broom'], ['lists', 'Lists', 'list'], ['atlas', 'Atlas', 'plane'], ['pages', 'Notes', 'page'], ['more', 'More', 'more']];
const DOCK = [['today', 'Today', 'today'], ['calendar', 'Calendar', 'cal'], ['tasks', 'Tasks', 'task'], ['lists', 'Lists', 'list'], ['more', 'More', 'more']];
const moreOn = keys => !keys.some(k => k !== 'more' && (k === 'tasks' ? U.view === 'tasks' : navOn(k)));
function navShortcuts(k) {
 const isList = k === 'lists', name = isList ? 'list' : 'page';
 const items = isList ? lists() : pages().slice(0, 8);
 const links = items.map(r => {
  const ic = isList ? (isGroceryList(r) ? 'cart' : 'list') : (r.icon || 'page');
  return `<button type="button" class="sl" data-act="${isList ? 'open-list' : 'open-rec'}" data-id="${esc(r.id)}">${icon(ic)}<span>${esc(r.title || 'Untitled')}</span>${isList ? `<small>${countOf(r) || ''}</small>` : ''}</button>`;
 }).join('');
 return `<button type="button" class="expand" data-act="shortcuts" data-id="${k}" aria-label="${isList ? 'Lists' : 'Notes'} shortcuts" aria-expanded="${!!U[k + 'Open']}" aria-controls="links-${k}">${icon('chevron', 16)}</button>
 <div class="shortcuts" id="links-${k}"${U[k + 'Open'] ? '' : ' hidden'}>${links}<button type="button" class="sl" data-act="new-${name}">${icon('plus')}New ${isList ? 'list' : 'note'}</button></div>`;
}
// The app icon's petals and star, without its dark square, so it sits lightly in light and dark.
const MARK = '<svg class="mark" viewBox="190 150 644 712" width="31" height="34" aria-hidden="true"><path fill="currentColor" d="M498 852C318 776 196 588 206 318C382 392 494 578 498 852ZM526 852C706 776 828 588 818 318C642 392 530 578 526 852Z"/><path class="st" d="M512 160Q531.6 280.4 652 300Q531.6 319.6 512 440Q492.4 319.6 372 300Q492.4 280.4 512 160Z"/></svg>';
function syncLabel() {
 return mode === 'shared' ? (stale ? '<span class="dot wait"></span>Can’t reach shared space' : readOnly ? '<span class="dot off"></span>View only' : '<span class="dot"></span>Shared' + (ME ? ' · ' + esc(pName(ME)) : '')) : mode === 'local' ? '<span class="dot wait"></span>This device only' : mode === 'gone' ? '<span class="dot off"></span>Disconnected' : 'Connecting…';
}
function avatar(id) {
 return `<span class="initial ${pc(id)}" aria-hidden="true">${esc(Array.from(pName(id).trim())[0]?.toUpperCase() || '?')}</span>`;
}
function owners(w) {
 const ids = whoList(w);
 if (!ids.length || HOME.people.length < 2) return '';
 return `<span class="owners" role="img" aria-label="${esc(whoText(w))}" title="${esc(whoText(w))}">${ids.slice(0, 2).map(avatar).join('')}${ids.length > 2 ? `<span class="initial pn">+${ids.length - 2}</span>` : ''}</span>`;
}
function e2eeOn() { return typeof VESTA !== 'undefined' && VESTA.household && VESTA.household.encrypted; }
function e2eePill() {
 const on = e2eeOn();
 return `<span class="e2ee${on ? '' : ' off'}" title="${on ? 'This household is encrypted' : 'This household is not encrypted yet'}">${icon('lock', 14)}<span>${on ? 'Encrypted' : 'Local'}</span></span>`;
}
function memberStack() {
 return `<span class="avatars" aria-hidden="true">${HOME.people.slice(0, 4).map(p => avatar(p.id)).join('')}</span>`;
}
function renderShell() {
 const sync = syncLabel();
 const v = U.view, C = counts();
 const add = v === 'family' || v === 'reset' || (v === 'pages' && U.detail) ? '' : `<button type="button" class="btn primary create" data-act="quick-add" aria-label="Add something">${icon('plus', 20)}Add</button>`;
 $('side').innerHTML = '';
 const current = (k, keys) => k === 'more' ? moreOn(keys) : k === 'tasks' ? U.view === 'tasks' : navOn(k);
 const pill = ([k, l, ic]) => `<button type="button" data-act="nav" data-v="${k}"${current(k, PRIMARY.map(([id]) => id)) ? ' aria-current="page"' : ''}>${icon(ic, 18)}<span>${l}</span></button>`;
 const dockKeys = DOCK.map(([id]) => id);
 $('dock').innerHTML = DOCK.map(([k, l, ic]) => `<button type="button" data-act="nav" data-v="${k}"${current(k, dockKeys) ? ' aria-current="page"' : ''}><span class="pill">${icon(ic)}${k === 'tasks' && C.tasks[0] ? `<i class="bub" aria-label="${C.tasks[0]} late">${C.tasks[0]}</i>` : ''}</span>${l}</button>`).join('');
 const filter = ['today', 'tasks', 'calendar', 'goals', 'house'].includes(v);
 const personLabel = U.who === 'all' ? 'Everyone' : U.who === ME ? 'Me' : pName(U.who);
 const showStatus = stale || readOnly || mode === 'gone';
 return `<div class="top">
 <button type="button" class="ws" data-act="household" aria-haspopup="dialog" aria-label="${esc(HOME.name || 'Our home')}, household menu">${MARK}<span class="ws-name">${esc(HOME.name || 'Our home')}</span>${memberStack()}${icon('down', 14)}</button>
 <nav class="nav-pill" aria-label="Main">${PRIMARY.map(pill).join('')}</nav>
 <div class="r">${e2eePill()}${filter ? `<button type="button" class="scope" data-act="scope" aria-haspopup="dialog" aria-label="Showing work for ${esc(personLabel)}">${U.who === 'all' ? icon('people', 18) : avatar(U.who)}<span>${esc(personLabel)}</span>${icon('down',14)}</button>` : ''}
 <button type="button" class="tsearch" data-act="search" aria-label="Search" aria-keyshortcuts="Control+k Meta+k">${icon('search', 20)}</button>
 <button type="button" class="iconbtn" data-act="nav" data-v="family" aria-label="Settings">${icon('tune', 20)}</button>
 ${themeBtn()}
 ${add}</div></div>
 ${showStatus ? `<div class="mobile-status" role="status">${sync}</div>` : ''}`;
}
function whoFilter() {
 return `<div class="seg people-filter" role="group" aria-label="Show things for"><button type="button" data-act="who" data-id="all" aria-pressed="${U.who === 'all'}">${icon('people',17)}Everyone</button>${HOME.people.map(p => `<button type="button" data-act="who" data-id="${esc(p.id)}" aria-pressed="${U.who === p.id}">${shape(p.id, 16)}${esc(p.id === ME ? 'Me' : p.name)}</button>`).join('')}</div>`;
}
const section = (t, body, n, extra) => `<h2><span>${esc(t)}</span>${extra || (n != null ? `<small>${n}</small>` : '')}</h2>${body}`;

/* ================= cards ================= */
function projChip(pid) { const p = pid && R.get(pid); return p ? `<span class="badge">${icon('project', 12)} ${esc(p.title)}</span>` : ''; }
function card(x, o = {}) {
 const r = x.r, t = today();
 const late = o.late;
 const dated = o.day || o.work && r.due === t;
 const taskDate = dated && !late ? '' : r.due ? (late ? 'Late since ' : '') + esc(dayLabel(r.due)) : 'No date';
 const taskInfo = [taskDate, r.time && esc(hm(r.time)), r.every && esc(everyText(r))].filter(Boolean).join(' · ');
 const upNext = x === o.nextEv || r === o.nextTask ? ' <span class="up-next">Up next</span>' : '';
 if (x.k === 'event') return `<li class="card appointment ${whoCls(r.who)}">
 <span class="time">${r.start ? esc(hm(r.start)) : 'All day'}${r.end && r.start ? `<small>${esc(hm(r.end))}</small>` : ''}</span>
 <button type="button" class="body" data-act="open-rec" data-id="${r.id}">
 <span class="ttl" dir="auto">${esc(r.title)}${upNext}</span>
 <span class="sub">${o.itinerary ? esc(shortDate(r.date)) : ''}${r.where ? `<span>${icon('pin', 14)}${esc(r.where)}</span>` : ''}${r.repeat ? `<span>${icon('repeat', 14)}${esc(repeatLabel(r.repeat))}</span>` : ''}${linkBadge(r)}</span></button>
 ${owners(r.who)}</li>`;
 if (x.k === 'task') return `<li class="card ${whoCls(r.who)}${r.done ? ' done' : ''}"><button type="button" class="tick" data-act="task-tick" data-id="${r.id}" aria-label="${r.done ? 'Undo' : 'Done'}: ${esc(r.title)}">${TICK}</button><button type="button" class="body" data-act="open-rec" data-id="${r.id}"><span class="ttl" dir="auto">${esc(r.title)}${upNext}</span><span class="sub${late ? ' late' : ''}">${waitState(r) === 'waiting' ? 'Waiting on ' + esc(r.waitOn) + (r.waitDue ? (waitLate(r) ? ' · late since ' : ' · due ') + esc(dayLabel(r.waitDue)) : '') + ' · follow up ' + esc(dayLabel(r.due)) : waitState(r) === 'back' ? 'Follow up with ' + esc(r.waitOn) + (!r.due ? '' : r.due < t ? ' since ' + esc(dayLabel(r.due)) : ' ' + esc(dayLabel(r.due).toLowerCase())) + (waitLate(r) ? ' · was due ' + esc(dayLabel(r.waitDue)) : '') : r.done ? 'Done' + (r.doneBy ? ' by ' + esc(pName(r.doneBy)) : '') : taskInfo}${waitState(r) ? ' · ' + esc(whoText(r.who)) : ''}${projChip(r.project)}${linkBadge(r)}</span></button>${owners(r.who)}${waitState(r) === 'waiting' ? `<span class="minis"><button type="button" class="mini" data-act="wait-stop" data-id="${r.id}">Stop waiting</button></span>` : ''}${late ? `<span class="minis"><button type="button" class="mini" data-act="task-snooze" data-id="${r.id}" data-n="1">Tomorrow</button><button type="button" class="mini" data-act="task-snooze" data-id="${r.id}" data-n="7">Next week</button></span>` : ''}</li>`;
 if (x.k === 'routine') return `<li class="card ${whoCls(r.who)}"><button type="button" class="tick" data-act="routine-done" data-id="${r.id}" aria-label="Done: ${esc(r.title)}">${TICK}</button><button type="button" class="body" data-act="open-rec" data-id="${r.id}"><span class="ttl" dir="auto">${esc(r.title)}</span><span class="sub${late ? ' late' : ''}">${(o.day || o.work && r.next === t) && !late ? '' : (late ? 'Late since ' + esc(shortDate(r.next)) : r.next === t ? 'Today' : r.next ? 'Next ' + esc(dayLabel(r.next)) : 'No date') + ' · '}${takesTurns(r) ? esc(turnText(r)) + ' · ' : ''}${esc(everyText({ every: r.every || 1, unit: r.unit || 'months' }))}${r.area ? ' · ' + esc(r.area) : ''}${r.lastDone ? ' · last ' + esc(shortDate(r.lastDone)) + (r.lastBy ? ' by ' + esc(pName(r.lastBy)) : '') : ''}</span></button>${owners(r.who)}${late ? `<span class="minis"><button type="button" class="mini" data-act="routine-snooze" data-id="${r.id}">Push a week</button></span>` : ''}</li>`;
 if (x.k === 'bill') return `<li class="card ${whoCls(r.who)}${r.paidFor ? ' done' : ''}"><button type="button" class="tick" data-act="bill-paid" data-id="${r.id}"${r.paidFor ? ' disabled' : ''} aria-label="Paid: ${esc(r.title)}">${TICK}</button><button type="button" class="body" data-act="open-rec" data-id="${r.id}"><span class="ttl" dir="auto">${esc(r.title)}</span><span class="sub${late ? ' late' : ''}">${o.work ? 'Bill · ' : ''}${r.paidFor ? 'Paid' : r.due ? (late ? 'Late since ' : 'Due ') + esc(dayLabel(r.due)) : 'No date'}${r.repeat ? ' · ' + esc(repeatLabel(r.repeat)) : ''} ${r.autopay ? '<span class="badge">Autopay</span>' : ''} ${linkBadge(r)}</span></button><span class="amt">${money(r.amount)}</span></li>`;
 if (x.k === 'goal') return `<li class="card ${areaCls(r.category)}"><button type="button" class="tick" data-act="goal-done" data-id="${r.id}" aria-label="Done: ${esc(r.title)}">${TICK}</button><button type="button" class="body" data-act="open-rec" data-id="${r.id}"><span class="ttl" dir="auto">${esc(r.title)}</span><span class="sub${r.due && r.due < t ? ' late' : ''}">Goal · ${r.due ? esc(dayLabel(r.due)) : 'No date'}${r.category ? ' · ' + esc(r.category) : ''}</span></button>${owners(r.who)}</li>`;
 if (x.k === 'trip') return `<li class="card appointment p0"><span class="kind">${icon('plane')}</span><button type="button" class="body" data-act="open-rec" data-id="${r.id}"><span class="ttl" dir="auto">${esc(r.title)}</span><span class="sub">${o.day === r.start ? 'Trip starts' : o.day === r.end ? 'Trip ends' : 'On the trip'}${r.where ? ' · ' + esc(r.where) : ''}</span></button></li>`;
 return `<li class="card appointment p3"><span class="kind">${icon('meal')}</span><button type="button" class="body" data-act="open-rec" data-id="${r.id}"><span class="ttl" dir="auto">${esc(r.title)}</span><span class="sub">Dinner${r.cook ? ' · ' + esc(pName(r.cook)) + ' cooking' : ''}</span></button></li>`;
}
const cards = (xs, o) => `<ul class="cards">${xs.map(x => card(x, o)).join('')}</ul>`;
function habitCard(g) {
 const on = doneNow(g), s = streak(g);
 return `<li class="habit ${areaCls(g.category)}"><button type="button" class="tick${on ? ' on' : ''}" data-act="habit" data-id="${g.id}" aria-pressed="${on}" aria-label="${on ? 'Undo check-in' : 'Check in'}: ${esc(g.title)}">${TICK}</button><button type="button" class="body" data-act="open-rec" data-id="${g.id}"><span class="ttl" dir="auto">${esc(g.title)}</span><span class="sub">${esc(g.cadence)} · ${on ? 'done ' + PER[g.cadence] : 'not yet ' + PER[g.cadence]}</span><span class="weeks" aria-hidden="true">${lastPeriods(g, 10).map(b => `<i${b ? ' class="on"' : ''}></i>`).join('')}</span></button><span class="streak">${s}<small>${UNIT[g.cadence]}${s === 1 ? '' : 's'}</small></span></li>`;
}

/* ================= quick capture ================= */
const DOWS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
// What events can do, of all the ways a task can repeat.
const EVENTREP = { '1 weeks': 'weekly', '2 weeks': 'biweekly', '1 months': 'monthly', '6 months': 'semiannual', '1 years': 'yearly' };
function parseCapture(raw, noList) {
 let s = ' ' + String(raw || '').trim() + ' ', date = '', time = '', list = null, kind = null;
 const t = today(), cut = re => { s = s.replace(re, ' '); };
 let m;
 if ((m = /\s(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?=[\s,.]|$)/i.exec(s))) { let h = +m[1] % 12; if (/p/i.test(m[3])) h += 12; time = pad(h) + ':' + pad(+(m[2] || 0)); cut(m[0]); }
 else if ((m = /\s(?:at\s+)?(noon|midday)\b/i.exec(s))) { time = '12:00'; cut(m[0]); }
 else if ((m = /\sat\s+(\d{1,2}):(\d{2})\b/i.exec(s))) { time = pad(+m[1]) + ':' + m[2]; cut(m[0]); }
 // "every Thursday", "every other week", "every 3 months"
 let every = 0, unit = '';
 if ((m = /\severy\s+(other\s+|second\s+|\d{1,2}\s+)?(day|week|month|year)s?\b/i.exec(s))) { every = m[1] ? parseInt(m[1], 10) || 2 : 1; unit = m[2].toLowerCase() + 's'; cut(m[0]); }
 else if ((m = /\severy\s+(other\s+|second\s+)?(?=(sun|mon|tue|wed|thu|fri|sat)(day|nesday|rsday|urday|sday)?s?\b)/i.exec(s))) { every = m[1] ? 2 : 1; unit = 'weeks'; s = s.replace(m[0], ' ').replace(/\b((?:sun|mon|tues|wednes|thurs|fri|satur)day)s\b/i, '$1'); }
 if (every > 99) { every = 0; unit = ''; }
 if ((m = /\s(today|tonight)\b/i.exec(s))) { date = t; if (/tonight/i.test(m[1]) && !time) time = '19:00'; cut(m[0]); }
 else if ((m = /\s(tomorrow|tmrw|tmr)\b/i.exec(s))) { date = addDays(t, 1); cut(m[0]); }
 else if ((m = /\s(?:on\s+)?(next\s+)?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday)?\b/i.exec(s))) { const dow = DOWS.indexOf(m[2].slice(0, 3).toLowerCase()); let n = (dow - new Date().getDay() + 7) % 7; if (n === 0) n = 7; if (m[1]) n += n < 7 ? 7 : 0; date = addDays(t, n); cut(m[0]); }
 else if ((m = /\s(?:on\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i.exec(s))) { const mo = MO.findIndex(x => x.toLowerCase() === m[1].slice(0, 3).toLowerCase()); let y = new Date().getFullYear(); let d = ymd(new Date(y, mo, +m[2])); if (d < t) d = ymd(new Date(y + 1, mo, +m[2])); date = d; cut(m[0]); }
 else if ((m = /\s(?:on\s+)?(\d{1,2})\/(\d{1,2})\b/.exec(s))) { let y = new Date().getFullYear(); let d = ymd(new Date(y, +m[1] - 1, +m[2])); if (d < t) d = ymd(new Date(y + 1, +m[1] - 1, +m[2])); date = d; cut(m[0]); }
 else if ((m = /\s(next week)\b/i.exec(s))) { date = addDays(startOfWeek(t), 7); cut(m[0]); }
 if (!noList) for (const l of lists()) { const re = new RegExp('\\s(?:to|for|on|at)\\s+(?:the\\s+)?' + l.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:\\s+list)?\\b', 'i'); if (re.test(s)) { list = l; s = s.replace(re, ' '); break; } }
 if (!noList && (m = /^\s*(we('re| are)\s+out of|we('re| are)\s+low on|out of|low on|buy|need to buy|need|pick up|add)\s+/i.exec(s))) { if (!list) list = /^\s*add/i.test(m[0]) ? null : groceryList(); if (list || !/^\s*add/i.test(m[0])) cut(m[0]); }
 // A time with no day means today ("call mom at 3pm"), so reminders know when to fire.
 if ((time || every) && !date) date = t;
 let title = s.replace(/\s+/g, ' ').trim().replace(/^[,.\-–]+|[,.\-–]+$/g, '').trim();
 title = title.charAt(0).toUpperCase() + title.slice(1);
 const repeat = EVENTREP[every + ' ' + unit] || '';
 kind = list ? 'item' : time && (!every || repeat) ? 'event' : 'task';
 return { title, date, time, list, kind, every, unit, repeat, dates: { due: date, time, every, unit, from: every ? date : ''} };
}
function captureBox(id) {
 return `<form data-form="capture" autocomplete="off" class="capbox"><div class="capture">${icon('plus',20)}<label class="vh" for="${id}">Add anything</label><input type="text" id="${id}" name="t" placeholder="Try “Dentist Tue 3pm”" enterkeyhint="done"><button type="submit" class="submit-capture" aria-label="Add" title="Add">${icon('enter',18)}</button></div><div class="cprev" id="${id}-prev" aria-live="polite"></div></form>`;
}
function capPreview(inp) {
 const box = $(inp.id + '-prev'); if (!box) return;
 const v = inp.value.trim(); if (!v) { box.innerHTML = ''; delete inp.dataset.kind; return; }
 const p = parseCapture(v); const k = inp.dataset.kind || p.kind;
 const when = p.date ? dayLabel(p.date) + (p.time ? ' ' + hm(p.time) : '') : p.time ? 'Today ' + hm(p.time) : '';
 const kinds = [['task', 'Task'], ['event', 'Event'], ['item', 'List'], ['page', 'Note']];
 box.innerHTML = `<span>Adds:</span>${kinds.map(([x, l]) => `<button type="button" data-act="cap-kind" data-id="${x}" aria-pressed="${k === x}">${l}</button>`).join('')}<span>“${esc(p.title || '…')}”${k === 'item' ? ' to ' + esc((p.list || groceryList() || { title: 'a list' }).title) : when ? ' · ' + esc(when) + (p.every && (k === 'task' || (k === 'event' && p.repeat)) ? ', ' + esc(everyText(p)) : '') : ''}</span>`;
}
function doCapture(inp) {
 const v = inp.value.trim(); if (!v) return;
 const p = parseCapture(v); const k = inp.dataset.kind || p.kind;
 if (!p.title) return;
 if (k === 'item') { const l = p.list || groceryList(); if (!l) { toast('Make a list first.'); return; } put({ id: uid('it'), type: 'item', list: l.id, title: p.title, done: false, order: Date.now(), qty: '', section: guessSection(p.title) }, 'added'); toast('Added to ' + l.title); }
 else if (k === 'event') { const d = p.date || today(); put({ id: uid('ev'), type: 'event', title: p.title, date: d, start: p.time, end: '', who: U.who === 'all' ? [] : [U.who], repeat: p.repeat, where: '', notes: '', links: [] }, 'added'); toast('Added to the calendar, ' + dayLabel(d)); }
 else if (k === 'page') { put({ id: uid('pg'), type: 'page', title: p.title, body: '', icon: 'page', links: [] }, 'added'); toast('Note created'); }
 else { put({ id: uid('tk'), type: 'task', title: p.title, ...p.dates, who: U.who === 'all' ? [me()] : [U.who], done: false, links: [], notes: '' }, 'added'); toast('Task added' + (p.date ? ' for ' + dayLabel(p.date) : '')); }
 // Saving redraws Today. Clear the field that is now on screen.
 const field = $(inp.id);
 field.value = ''; capPreview(field); field.focus({ preventScroll: true });
}

/* ================= Today ================= */
function viewToday() {
 const t = today(), d = new Date(), hr = d.getHours();
 const part = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
 const its = itemsOn(t), nowHm = `${pad(hr)}:${pad(d.getMinutes())}`;
 const work = datedWork();
 const late = work.filter(x => x.late).sort(byDeadline), lateN = late.length;
 const waitingT = work.filter(x => x.waiting).sort(byDeadline);
 const habits = goals().filter(g => g.cadence && g.status !== 'Done' && forF(g));
 const focusH = habits.filter(g => !doneNow(g) && ['Daily', 'Weekly', 'Biweekly'].includes(g.cadence)).sort((a, b) => CAD.indexOf(a.cadence) - CAD.indexOf(b.cadence));
 const nextEv = its.find(x => x.k === 'event' && x.r.start && x.r.start >= nowHm);
 const week = Array.from({ length: 7 }, (_, i) => addDays(t, i));
 const strip = `<div class="strip" role="group" aria-label="Next 7 days">${week.map(dd => { const n = itemsOn(dd); const dt = pd(dd); return `<button type="button" class="day${dd === t ? ' on' : ''}" data-act="cal-day" data-id="${dd}" aria-label="${WDL[dt.getDay()]} ${dt.getDate()}, ${n.length} things"><span>${WD[dt.getDay()]}</span><b>${dt.getDate()}</b><span class="pips">${n.slice(0, 3).map(x => `<i class="${x.k === 'goal' ? areaCls(x.r.category) : whoCls(x.who)}"></i>`).join('')}</span></button>`; }).join('')}</div>`;
 const groc = groceryList(); const gl = groc ? itemsOf(groc.id).filter(i => !i.done) : [];
 const tonight = of('meal').find(m => m.date === t);
 const due30 = bills().filter(b => !b.paidFor && b.due && b.due <= addDays(t, 30));
 const activeP = projects().filter(p => p.status === 'In progress' || p.status === 'Planning');
 const q = quarterOf(addDays(t, 12)), [qs, qe] = qRange(q.y, q.q);
 const qGoals = goals().filter(g => !g.cadence && g.status !== 'Done' && g.due && g.due >= qs && (g.start || g.due) <= qe);
 const nextTrip = trips().find(x => (x.end || x.start || '9') >= t);
 const tile = (cls, ic, act, v, id, name, big, small) => `<button type="button" class="summary ${cls}" data-act="${act}"${v ? ` data-v="${v}"` : ''}${id ? ` data-id="${esc(id)}"` : ''}>
 <span class="summary-icon">${icon(ic, 20)}</span><span class="summary-copy"><b>${esc(name)}</b><small>${esc(small)}</small></span>
 ${big ? `<span class="value" dir="auto">${esc(big)}</span>` : ''}${icon('chevron', 15)}</button>`;
 const lastReset = HOME.lastReset ? diffDays(t, HOME.lastReset) : 99;
 const showReset = lastReset >= 7 || (lastReset >= 5 && [0, 6, 1].includes(d.getDay()));
 const heading = (ic, title, n, action = '') => `<h2>${icon(ic, 21)}${title}${n ? `<small>${n}</small>` : ''}${action}</h2>`;
 const add = kind => `<button type="button" class="section-add" data-act="new-${kind}" data-id="${t}" aria-label="Add ${kind} today" title="Add ${kind} today">${icon('plus', 19)}</button>`;
 const scheduled = x => ['event', 'trip', 'meal'].includes(x.k);
 const agenda = its.filter(scheduled);
 const due = its.filter(x => !scheduled(x) && !x.r.paidFor && !(x.k === 'task' && taskLate(x.r)));
 const nextTask = !nextEv && !lateN && (due.find(x => x.k === 'task')?.r ||
  openTasks().filter(k => k.due > t && forF(k) && waitState(k) !== 'waiting').sort((a, b) => a.due.localeCompare(b.due))[0]);
 const jobs = routines().filter(forF);
 const choreDue = jobs.filter(r => r.next && r.next <= t);
 const choreDone = jobs.filter(r => r.lastDone === t);
 const choreTotal = choreDue.length + choreDone.filter(r => !choreDue.includes(r)).length;
 const chorePct = choreTotal ? Math.round(choreDone.length / choreTotal * 100) : (jobs.length ? 100 : 0);
 const eventN = agenda.filter(x => x.k === 'event').length;
 const tripStat = nextTrip && nextTrip.start ? (diffDays(nextTrip.start, t) > 0 ? diffDays(nextTrip.start, t) + 'd' : 'Now') : '—';
 const listChoices = lists();
 if (U.todayList && !listChoices.some(l => l.id === U.todayList)) U.todayList = '';
 const todayList = listChoices.find(l => l.id === U.todayList) || groc || listChoices[0];
 const todayItems = todayList ? itemsOf(todayList.id).filter(i => isPlainList(todayList) || !i.done).slice(0, 6) : [];
 const packTrip = nextTrip;
 const packItems = packTrip ? of('pack').filter(i => i.trip === packTrip.id && !i.done).slice(0, 6) : [];
 const noteCards = pages().slice(0, 3);
 const wikiOf = p => [...String(p.body || '').matchAll(/\[\[([^\]]+)\]\]/g)].map(m => m[1]).slice(0, 3);
 const tagsFor = p => typeof tagsOf === 'function' ? tagsOf(p).slice(0, 3) : [];
 const bentoHead = (title, chip, extra = '') => `<div class="c-head"><h2>${title}</h2>${chip ? `<span class="pill-chip">${chip}</span>` : ''}${extra}</div>`;
 return `<div class="bento">
 <section class="bento-card hero-card span-12">
  <div class="hero-copy">
   <div class="date">${icon('today', 18)}${WDL[d.getDay()]}, ${MOL[d.getMonth()]} ${d.getDate()}
   ${lateN ? `<button type="button" class="late-link" data-act="show-late">${lateN} late</button>` : ''}</div>
   <h1 id="screen-title" tabindex="-1">${part}${ME ? ', ' + esc(pName(ME)) : ''}</h1>
   <p class="hero-weather">Weather stays off this device. The day below uses the household’s own plans.</p>
  </div>
  <div class="statbar">
   <div><b>${eventN}</b><small>Events today</small></div>
   <div><b>${chorePct}%</b><small>Chores done</small></div>
   <div><b>${esc(tripStat)}</b><small>${nextTrip ? esc(nextTrip.title) : 'Next trip'}</small></div>
  </div>
 </section>
 <section class="bento-card span-12 capture-card">${whoFilter()}${captureBox('cap-today')}<div class="phone-week">${strip}</div></section>
 <section class="bento-card span-7 schedule-card">
  ${bentoHead('Schedule', agenda.length ? agenda.length + ' today' : 'Clear', `<button type="button" class="linkish" data-act="nav" data-v="calendar">Calendar ${icon('arrow', 16)}</button>`)}
  ${agenda.length ? cards(agenda, { day: t, nextEv }) : `<button type="button" class="free-day" data-act="new-event" data-id="${t}">${icon('cal',19)}<span>No events today</span>Add event</button>`}
  ${add('event')}
 </section>
 <section class="bento-card span-5 chores-card">
  ${bentoHead('Chores & Sunday Reset', chorePct + '%', `<button type="button" class="linkish" data-act="nav" data-v="chores">Chores ${icon('arrow', 16)}</button>`)}
  <div class="bar chore-bar" role="progressbar" aria-label="Chore progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${chorePct}"><span style="width:${chorePct}%"></span></div>
  ${choreDue.length ? `<ul class="cards">${choreDue.slice(0, 5).map(r => card({ k: 'routine', r }, { day: t, late: routineLate(r) })).join('')}</ul>` : '<p class="empty">No chores due today.</p>'}
  ${pointsOn() ? `<p class="points-pill">${weekPoints(thisWeek())} of ${targetFor(thisWeek())} points this week</p>` : ''}
  ${showReset ? `<button type="button" class="summary reset-link" data-act="nav" data-v="reset"><span class="summary-copy"><b>Weekly review</b><small>${HOME.lastReset ? 'Last done ' + dayLabel(HOME.lastReset) : 'Plan the week together'}</small></span>${icon('chevron', 15)}</button>` : ''}
 </section>
 ${lateN ? `<section class="overdue" id="overdue" tabindex="-1">${heading('clock', 'Late', lateN)}${cards(late, { late: true })}</section>` : ''}
 <section class="bento-card span-7">
  ${bentoHead('To do', due.length ? String(due.length) : 'Clear', add('task'))}
  ${due.length ? cards(due, { day: t, nextTask }) : '<p class="empty">Nothing due today.</p>'}
  ${nextTask && nextTask.due > t ? `${heading('arrow', 'Next up')}${cards([{ k: 'task', r: nextTask }])}` : ''}
  ${waitingT.length ? `${heading('clock', 'Waiting', waitingT.length)}${cards(waitingT)}` : ''}
  ${focusH.length ? `${heading('goal', 'Habit check-ins', focusH.length, '<button type="button" class="linkish" data-act="gview" data-id="habits">All habits</button>')}<ul class="cards">${focusH.slice(0, 5).map(habitCard).join('')}</ul>` : ''}
 </section>
 <section class="bento-card span-5 lists-card">
  ${bentoHead('Lists & Packing', todayList ? countOf(todayList) + ' left' : 'None', `<button type="button" class="linkish" data-act="nav" data-v="lists">Lists ${icon('arrow', 16)}</button>`)}
  ${listChoices.length ? `<div class="seg list-tabs" role="tablist">${listChoices.slice(0, 4).map(l => `<button type="button" data-act="today-list" data-id="${esc(l.id)}" aria-pressed="${todayList && todayList.id === l.id}">${esc(l.title)}</button>`).join('')}</div>` : ''}
  ${todayItems.length ? `<ul class="items">${todayItems.map(i => `<li class="item${i.done ? ' done' : ''}">${isPlainList(todayList) ? '<span class="bullet" aria-hidden="true"></span>' : `<button type="button" class="ctick${i.done ? ' on' : ''}" data-act="item-tick" data-id="${i.id}" aria-label="${i.done ? 'Put back' : 'Check off'}: ${esc(i.title)}">${TICK}</button>`}<button type="button" class="ib" data-act="open-rec" data-id="${i.id}"><span class="ttl" dir="auto">${esc(i.title)}</span></button>${owners(i.who)}</li>`).join('')}</ul>` : `<p class="empty">${todayList ? 'All done.' : 'Make a list to start packing or shopping.'}</p>`}
  ${packItems.length ? `<h2>Packing</h2><ul class="items">${packItems.map(p => `<li class="item"><button type="button" class="ctick${p.done ? ' on' : ''}" data-act="pack-tick" data-id="${p.id}" aria-label="Packed: ${esc(p.title)}">${TICK}</button><button type="button" class="ib" data-act="open-rec" data-id="${p.id}"><span class="ttl">${esc(p.title)}</span><span class="sub">${esc(whoText(p.who))}</span></button></li>`).join('')}</ul>` : ''}
 </section>
 <section class="bento-card span-6 atlas-card">
  ${bentoHead('Travel Atlas', nextTrip ? tripLineSafe(nextTrip) : 'No trip', `<button type="button" class="linkish" data-act="nav" data-v="atlas">Explore ${icon('arrow', 16)}</button>`)}
  <div class="atlas-preview">
   <div class="atlas-canvas" aria-hidden="true"></div>
   ${nextTrip ? `<button type="button" class="trip-badge" data-act="open-rec" data-id="${esc(nextTrip.id)}"><b>${esc(nextTrip.title)}</b><small>${esc(nextTrip.where || tripLineSafe(nextTrip))}</small></button>` : '<p class="empty">Plan a trip to see it here.</p>'}
  </div>
 </section>
 <section class="bento-card span-6 notes-card">
  ${bentoHead('Linked Notes', noteCards.length ? String(noteCards.length) : 'None', `<button type="button" class="linkish" data-act="nav" data-v="pages">Notes ${icon('arrow', 16)}</button>`)}
  ${noteCards.length ? noteCards.map(p => `<button type="button" class="mini-note" data-act="open-rec" data-id="${esc(p.id)}"><b dir="auto">${esc(p.title || 'Untitled')}</b><span>${wikiOf(p).map(w => `<i class="wiki">[[${esc(w)}]]</i>`).join('')}${tagsFor(p).map(tag => `<i class="hash">#${esc(tag)}</i>`).join('')}</span></button>`).join('') : '<p class="empty">Notes you pin or edit recently show up here.</p>'}
 </section>
 <section class="bento-card span-12 glance">
  ${bentoHead('At a glance', '')}
  <section class="week-box"><h2>Next 7 days<button type="button" class="linkish" data-act="nav" data-v="calendar">Calendar ${icon('arrow', 16)}</button></h2>${strip}</section>
${tile('p2', 'cart', 'open-list', '', groc && groc.id, groc ? groc.title : 'Shopping', gl.length + (gl.length === 1 ? ' item' : ' items'), gl.slice(0, 3).map(i => i.title).join(', ') || (groc ? 'All done' : 'Create a list'))}
${tile('p3', 'meal', 'nav', 'meals', '', 'Dinner tonight', tonight ? tonight.title : 'Not planned', tonight ? (tonight.cook ? pName(tonight.cook) + ' cooking' : 'Planned') : 'Plan the week')}
${tile('p1', 'bill', 'nav', 'money', '', 'Bills, next 30 days', money(due30.reduce((s, b) => s + (+b.amount || 0), 0)), due30.length ? due30.length + (due30.length === 1 ? ' bill' : ' bills') + ', next ' + due30[0].title : bills().length ? 'Nothing due' : 'Add your bills')}
${tile('p3', 'project', 'nav', 'projects', '', 'Projects', activeP.length + ' active', activeP[0] ? activeP[0].title : projects().length ? 'None active' : 'Start one')}
${tile('p4', 'goal', 'gview', '', 'quarter', 'Goals this quarter', qGoals.length + ' in Q' + q.q, qGoals[0] ? 'Next: ' + qGoals.sort((a, b) => a.due.localeCompare(b.due))[0].title : 'Nothing due')}
${tile('p0', 'plane', nextTrip ? 'open-rec' : 'nav', nextTrip ? '' : 'trips', nextTrip && nextTrip.id, 'Next trip', nextTrip ? nextTrip.title : 'Plan a trip', nextTrip && nextTrip.start ? (diffDays(nextTrip.start, t) > 0 ? diffDays(nextTrip.start, t) + ' days away' : 'Happening now') : nextTrip ? 'Dates not set' : trips().length + ' trips')}
 </section>
</div>`;
}
const tripLineSafe = tr => { const t = today(); if (!tr.start) return 'Dates not set'; const d = diffDays(tr.start, t); return d > 1 ? d + ' days away' : d === 1 ? 'Tomorrow' : d === 0 ? 'Starts today' : (tr.end || tr.start) >= t ? 'Happening now' : 'Finished'; };

/* ================= Calendar ================= */
function viewCalendar() {
 const sel = U.calDay || today();
 const mStart = sel.slice(0, 8) + '01';
 const m0 = pd(mStart), first = (m0.getDay() + 6) % 7, daysIn = new Date(m0.getFullYear(), m0.getMonth() + 1, 0).getDate();
 const seg = `<div class="calendar-controls"><div class="seg" role="group" aria-label="Calendar view">
 <button type="button" data-act="cal-mode" data-id="month" aria-pressed="${U.calMode === 'month'}">Month</button>
 <button type="button" data-act="cal-mode" data-id="week" aria-pressed="${U.calMode === 'week'}">Week</button></div>
 <button type="button" class="back-today" data-act="cal-day" data-id="${today()}">Today</button></div>`;
 let body;
 if (U.calMode === 'week') {
  const ws = startOfWeek(sel);
  body = `<div class="monthbar"><button type="button" class="round" data-act="cal-week" data-id="-7" aria-label="Previous week">‹</button><b>Week of ${esc(shortDate(ws))}</b><button type="button" class="round" data-act="cal-week" data-id="7" aria-label="Next week">›</button></div>` +
   Array.from({ length: 7 }, (_, i) => addDays(ws, i)).map(dd => { const its = itemsOn(dd); return `<h2><span>${esc(dayLabel(dd))}</span><small>${esc(shortDate(dd))}</small></h2>${its.length ? `<ul class="cards">${its.map(x => card(x, { day: dd })).join('')}</ul>` : `<button type="button" class="empty" style="width:100%;text-align:left;border:0" data-act="new-event" data-id="${dd}">Free · add something</button>`}`; }).join('');
 } else {
  const cells = [];
  for (let i = 0; i < first; i++) cells.push('<span></span>');
  for (let dn = 1; dn <= daysIn; dn++) {
   const dd = ymd(new Date(m0.getFullYear(), m0.getMonth(), dn)); const its = itemsOn(dd);
   const cls = x => x.k === 'goal' ? areaCls(x.r.category) : x.k === 'trip' ? 'p0' : x.k === 'bill' ? 'p1' : whoCls(x.who);
   cells.push(`<button type="button" class="cd${dd === sel ? ' sel' : ''}${dd === today() ? ' now' : ''}" data-act="cal-day" data-id="${dd}" aria-label="${MOL[m0.getMonth()]} ${dn}, ${its.length} things"${dd === today() ? ' aria-current="date"' : ''} aria-pressed="${dd === sel}"><b>${dn}</b><span class="pips">${its.slice(0, 3).map(x => `<i class="${cls(x)}"></i>`).join('')}</span><span class="lbl">${its.slice(0, 2).map(x => `<span class="${cls(x)}">${esc(x.title)}</span>`).join('')}${its.length > 2 ? `<span class="pn">+${its.length - 2} more</span>` : ''}</span></button>`);
  }
  const its = itemsOn(sel);
  body = `<div class="calendar-layout"><section><div class="monthbar"><button type="button" class="round" data-act="cal-month" data-id="-1" aria-label="Previous month">${icon('left',20)}</button><b>${MOL[m0.getMonth()]} ${m0.getFullYear()}</b><button type="button" class="round" data-act="cal-month" data-id="1" aria-label="Next month">${icon('chevron',20)}</button></div>
<div class="month"><div class="wd">${[...WD.slice(1), WD[0]].map(x => `<span>${x}</span>`).join('')}</div><div class="cells">${cells.join('')}</div></div></section>
<section class="selected-day"><h2 aria-live="polite">${esc(dayLabel(sel))}${Math.abs(diffDays(sel, today())) <= 1 ? `<small>${esc(shortDate(sel))}</small>` : ''}</h2>${its.length ? `<ul class="cards">${its.map(x => card(x, { day: sel, late: x.k !== 'event' && sel < today() })).join('')}</ul>` : '<p class="empty">Nothing on this day.</p>'}</section></div>`;
 }
 return `<div class="headrow"><h1 id="screen-title" tabindex="-1">Calendar</h1>
 <button type="button" class="btn sm primary" data-act="new-event" data-id="${sel}">${icon('plus', 16)} Add event</button></div>
 <div class="filters calendar-options">${whoFilter()}${seg}</div>${body}
 <div class="btns calendar-files"><button class="linkish" type="button" data-act="import-ics">${icon('ul', 16)} Import calendar</button><button class="linkish" type="button" data-act="export">${icon('dl', 16)} Export with reminders</button></div>`;
}

/* ================= Tasks ================= */
const WORK_KINDS = { task: 'Tasks', routine: 'Home jobs', bill: 'Bills', goal: 'Goals', habit: 'Habits', pack: 'Packing', item: 'Lists' };
function workChecklists(kind, project) {
 let count = 0;
 const part = (parent, rows, action) => {
  if (!rows.length) return '';
  count += rows.length;
  return `<details class="more checklist" data-disclosure="check-${esc(parent.id)}"><summary>${esc(parent.title)} · ${rows.length} left</summary><ul class="cards">${rows.map(r =>
   `<li class="card"><button class="tick" type="button" data-act="${action}" data-id="${r.id}" aria-label="Done: ${esc(r.title)}">${TICK}</button>
   <button type="button" class="body" data-act="open-rec" data-id="${r.id}"><span class="ttl">${esc(r.title)}</span><span class="sub">${esc(r.type === 'pack' ? whoText(r.who) : r.qty || r.section || '')}</span></button></li>`).join('')}</ul></details>`;
 };
 const packing = !kind || kind === 'pack' ? trips().filter(tr => project ? project === tr.id : !tr.end || tr.end >= today()).map(tr =>
  part(tr, of('pack').filter(i => i.trip === tr.id && !i.done && forF(i)), 'pack-tick')).join('') : '';
 const shopping = !project && (!kind || kind === 'item') ? lists().filter(l => !isPlainList(l)).map(l =>
  part(l, itemsOf(l.id).filter(i => !i.done && forF(i)), 'item-tick')).join('') : '';
 return { count, html: (packing ? section('Packing', packing) : '') + (shopping ? section('Lists', shopping) : '') };
}
function taskPreview(input) {
 const p = parseCapture(input.value, true);
 const parts = [p.date && dayLabel(p.date), p.time && hm(p.time), p.every && everyText(p)];
 $('newtask-preview').textContent = parts.filter(Boolean).join(' · ');
}
function inlineEntry(kind, id, placeholder, scope) {
 return `<form data-form="${kind}" class="entry-line" autocomplete="off">
 <label for="${id}">${icon('plus',20)}<span class="vh">${esc(placeholder)}</span></label>
 <input type="text" id="${id}" data-draft="${id}-${esc(scope)}" name="t" placeholder="${esc(placeholder)}" enterkeyhint="done" required${kind === 'task-inline' ? ' aria-describedby="newtask-preview"' : ''}>
 ${kind === 'task-inline' ? '<button type="button" class="entry-details" data-act="task-details" aria-haspopup="dialog" aria-label="Task details">Details</button>' : ''}
 <button type="submit" aria-label="Add">${icon('enter',18)}</button></form>`;
}
function taskGroup(date, t = today(), end = addDays(t, 7)) {
 if (!date) return 'No date';
 if (date < t) return 'Late';
 if (date === t) return 'Today';
 return date <= end ? 'Next 7 days' : 'Later';
}
function workSection([name, xs, overdue]) {
 if (!xs.length) return '';
 const rows = cards(xs, { late: overdue, work: true });
 if (xs.length < 6 || overdue || name === 'Today') return section(name, rows, xs.length);
 return `<details class="work-group" data-disclosure="group-${name}"><summary>${name} <small>${xs.length}</small>${icon('chevron',18)}</summary>${rows}</details>`;
}
function viewTasks() {
 const t = today();
 const ps = [...projects(), ...trips()];
 if (!ps.some(p => p.id === U.taskProject)) U.taskProject = '';
 const pf = U.taskProject, kind = U.workKind || '';
 const matches = r => (!pf || r.project === pf) && (!kind || kind === r.type);
 const work = datedWork().filter(x => matches(x.r)).sort(byDeadline);
 const waiting = work.filter(x => x.waiting);
 const open = work.filter(x => !x.waiting);
 const wkEnd = addDays(t, 7);
 const buckets = new Map(['Late', 'Today', 'Next 7 days', 'Later', 'Autopay', 'No date'].map(name => [name, []]));
 for (const x of open) {
  const name = x.late ? 'Late' : x.due && x.due < t ? 'Autopay' : taskGroup(x.due, t, wkEnd);
  buckets.get(name).push(x);
 }
 const late = buckets.get('Late');
 const groups = [...buckets].map(([name, xs]) => [name, xs, name === 'Late']);
 groups.push(['Waiting', waiting]);
 const hs = !pf && (!kind || kind === 'habit') ? goals().filter(g => g.cadence && g.status !== 'Done' && forF(g) && !doneNow(g)) : [];
 const checks = workChecklists(kind, pf);
 const manual = !kind || kind === 'task';
 const summary = [];
 if (open.length || (!checks.count && !hs.length)) summary.push(open.length + ' open');
 if (waiting.length) summary.push(waiting.length + ' waiting');
 if (late.length) summary.push(`<span class="late">${late.length} late</span>`);
 if (hs.length) summary.push(hs.length + (hs.length === 1 ? ' check-in' : ' check-ins'));
 if (checks.count) summary.push(checks.count + (checks.count === 1 ? ' checklist item' : ' checklist items'));
 const mine = tasks().filter(r => matches(r) && forF(r));
 const done = mine.filter(k => k.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
 const recent = done.filter(k => k.doneAt && Date.now() - k.doneAt < 7 * 864e5).length + mine.filter(k => k.every && k.lastDone && diffDays(t, k.lastDone) < 7).length;
 const tabs = [['', 'All work'], ['habit', 'Check-ins'], ['item', 'List items']];
 const selected = tabs.some(([k]) => k === kind) && !pf ? kind : null;
 const filterName = pf ? R.get(pf).title : WORK_KINDS[kind] || 'Filter';
 const add = { task: 'task', routine: 'routine', goal: 'goal', bill: 'bill', habit: 'habit' }[kind || 'task'];
 return `<div class="headrow work-head"><h1 id="screen-title" tabindex="-1">Tasks</h1>
 <label class="work-filter${selected === null ? ' active' : ''}">${icon('tune', 19)}<span>${esc(selected === null ? filterName : 'Filter')}</span>
 <select id="task-project-filter" data-change="task-proj" aria-label="Filter by type or project"><option value="">All work</option>
 <optgroup label="Type">${Object.entries(WORK_KINDS).map(([k,l]) => `<option value="type:${k}"${kind === k ? ' selected' : ''}>${l}</option>`).join('')}</optgroup>
 ${ps.length ? `<optgroup label="Projects">${ps.map(p => `<option value="${esc(p.id)}"${pf === p.id ? ' selected' : ''}>${esc(p.title)}</option>`).join('')}</optgroup>` : ''}</select></label>
 ${add && !manual ? `<button type="button" class="round-action" data-act="new-${add}" aria-label="New ${add === 'routine' ? 'house job' : add}">${icon('plus', 22)}</button>` : ''}</div>
 ${whoFilter()}
 <div class="work-tabs" role="group" aria-label="Task view">${tabs.map(([k,label]) => `<button type="button" data-act="work-tab" data-id="${k}" aria-pressed="${selected === k}">${label}</button>`).join('')}</div>
 <p class="work-total">${summary.slice(0, 3).join(' · ')}</p>
 ${manual ? inlineEntry('task-inline', 'newtask', 'Add a task', pf) + '<p id="newtask-preview" role="status"></p>' : ''}
 ${groups.map(workSection).join('')}
 ${!work.length && !hs.length && !checks.count ? '<p class="empty" style="margin-top:16px">Nothing open here.</p>' : ''}
 ${hs.length ? section('Habit check-ins', `<ul class="cards">${hs.map(habitCard).join('')}</ul>`, hs.length) : ''}
 ${checks.html}
 ${summary.length > 3 || (manual && recent) ? `<p class="work-total">${[...summary.slice(3), manual && recent ? recent + (recent === 1 ? ' task done' : ' tasks done') + ' this week' : ''].filter(Boolean).join(' · ')}</p>` : ''}
 ${done.length ? `<details class="more" data-disclosure="done"><summary>Done (${done.length})</summary>${cards(done.slice(0, 40).map(r => ({ k: 'task', r })))}</details>` : ''}`;
}

/* ================= Lists ================= */
const SECTIONS = ['Produce', 'Dairy & eggs', 'Meat & fish', 'Bakery', 'Pantry', 'Frozen', 'Drinks', 'Household', 'Other'];
function guessSection(t) {
 t = String(t).toLowerCase();
 const m = [[/milk|cream|yog|cheese|butter|egg/, 1], [/chicken|beef|pork|steak|salmon|fish|shrimp|turkey|bacon|sausage|ground/, 2], [/bread|bagel|tortilla|bun|roll|croissant/, 3], [/frozen|ice cream|pizza/, 5], [/water|juice|soda|coffee|tea\b|wine|beer|sparkling/, 6], [/paper|towel|soap|detergent|bleach|trash|foil|wrap|sponge|toilet|battery|bulb|filter/, 7], [/apple|banana|berr|avocado|lettuce|spinach|kale|onion|garlic|tomato|pepper|lime|lemon|carrot|potato|cilantro|herb|broccoli|fruit|veg/, 0], [/rice|pasta|bean|flour|sugar|oil|sauce|salt|spice|cereal|oat|stock|broth|can|noodle|salsa/, 4]];
 for (const [rx, i] of m) if (rx.test(t)) return SECTIONS[i];
 return 'Other';
}
function itemPic(t) {
 t = String(t).toLowerCase();
 const m = [[/milk|cream|yogurt/, 'milk'], [/egg/, 'egg'], [/bread|tortilla|bagel|bun/, 'bread'], [/apple|banana|fruit|berr|avocado/, 'apple'], [/coffee|tea\b/, 'cup'], [/spinach|lettuce|salad|herb|cilantro|kale|onion|pepper/, 'leaf'], [/water|juice|lime|lemon/, 'drop'], [/bulb|batter|charger/, 'bolt'], [/fish|salmon|tuna|shrimp/, 'fish'], [/chicken|beef|pork|steak|meat/, 'meat'], [/frozen|ice/, 'snow'], [/soap|detergent|bleach|cleaner/, 'soap'], [/screw|nail|tape|paint|caulk|filter|guard|wood/, 'tool'], [/rice|bean|pasta|sauce|stock|can/, 'can'], [/book|card|paper/, 'book']];
 for (const [rx, k] of m) if (rx.test(t)) return k;
 return 'bag';
}
function viewLists() {
 const ls = lists();
 let cur = ls.find(l => l.id === U.listId) || ls[0];
 if (cur) U.listId = cur.id;
 if (!cur) return `<h1 id="screen-title" tabindex="-1">Lists</h1><button type="button" class="btn" data-act="new-list">${icon('plus',18)}New list</button><p class="empty" style="margin-top:16px">No lists yet. Make one for groceries, the hardware store or errands.</p><button type="button" class="btn wide" data-act="new-shopping">${icon('cart',18)} Create shopping list</button>`;
 const plain = isPlainList(cur), its = itemsOf(cur.id), open = plain ? its : its.filter(i => !i.done), got = plain ? [] : its.filter(i => i.done), groc = isGroceryList(cur);
 const row = i => `<li class="item${plain ? ' plain' : i.done ? ' done' : ''}">
 ${plain ? '<span class="bullet" aria-hidden="true"></span>' : `<button type="button" class="ctick ${i.doneBy ? pc(i.doneBy) : 'p2'}${i.done ? ' on' : ''}" data-act="item-tick" data-id="${i.id}" aria-label="${i.done ? 'Put back' : 'Check off'}: ${esc(i.title)}">${TICK}</button>`}
 <button type="button" class="ib" data-act="open-rec" data-id="${i.id}"><span class="ttl" dir="auto">${esc(i.title)}</span>${i.qty || i.by ? `<span class="sub">${esc(i.qty || '')}${i.qty && i.by ? ' · ' : ''}${i.by ? 'Added by ' + esc(pName(i.createdBy || i.by)) : ''}</span>` : ''}</button>
 <button type="button" class="xbtn" data-act="item-del" data-id="${i.id}" aria-label="Remove ${esc(i.title)}">${icon('x')}</button></li>`;
 const openHtml = !open.length ? `<p class="empty" style="margin-top:14px">${!its.length ? 'No items yet.' : 'All done.'}</p>` : groc ? SECTIONS.map(s => { const g = open.filter(i => (i.section || guessSection(i.title)) === s); return g.length ? `<p class="sectionrow">${esc(s)}</p><ul class="items" style="margin-top:0">${g.map(row).join('')}</ul>` : ''; }).join('') : `<ul class="items">${open.map(row).join('')}</ul>`;
 const have = new Set(open.map(i => i.title.toLowerCase()));
 const again = plain ? [] : (cur.recent || []).filter(t => !have.has(String(t).toLowerCase())).slice(0, 16);
 return `<div class="headrow list-head">
 <h1 id="screen-title" tabindex="-1"><button class="list-switch" type="button" data-act="choose-list" aria-haspopup="dialog"><span>${esc(cur.title)}</span>${icon('down',20)}</button></h1>
 <button type="button" class="plain-icon" data-act="list-menu" data-id="${cur.id}" aria-label="List settings">${icon('dots',24)}</button></div>
 <div class="list-progress">${plain ? its.length + ' items' : `${open.length} left${got.length ? ` · ${got.length} completed` : ''}<progress value="${got.length}" max="${its.length || 1}" aria-label="List progress"></progress>`}</div>
 ${inlineEntry('add-item','newitem', 'Add an item', cur.id)}
${groc ? `<div class="shopping-tools">${icon('meal',18)}<button type="button" class="linkish" data-act="go-meals-week" data-id="${startOfWeek(today())}">Meal plan ${icon('arrow',14)}</button>
 ${unshoppedMeals(startOfWeek(today())).length ? `<button type="button" class="btn sm" data-act="shop-here" data-id="${cur.id}">Add this week’s ingredients</button>` : ''}</div>` : ''}
${again.length ? `<div class="again" role="group" aria-label="Buy again">${again.map(t => `<button type="button" data-act="again" data-id="${esc(t)}">${icon('plus')}${esc(t)}</button>`).join('')}</div>` : ''}
${openHtml}
${got.length ? `<h2><span>Completed</span><button type="button" class="linkish" data-act="clear-got" data-id="${cur.id}">Clear ${got.length}</button></h2><ul class="items">${got.map(row).join('')}</ul>` : ''}`;
}

/* ================= House ================= */
const SUGGESTED_ROUTINES = [['Replace HVAC filter', 3, 'months', 'Utility'], ['Check foundation and door frames for new cracks', 3, 'months', 'Whole house'], ['Test smoke and CO alarms', 6, 'months', 'Whole house'], ['Clean gutters', 6, 'months', 'Outside'], ['Pest control', 3, 'months', 'Outside'], ['Flush water heater', 12, 'months', 'Garage'], ['Clean dryer vent', 12, 'months', 'Laundry'], ['Clean fridge coils', 12, 'months', 'Kitchen'], ['Clean dishwasher filter', 1, 'months', 'Kitchen'], ['Deep clean bathrooms', 2, 'weeks', 'Bathrooms'], ['Change bed sheets', 1, 'weeks', 'Bedroom'], ['Mow and edge the lawn', 1, 'weeks', 'Outside']];
function viewHouse() {
 const rs = routines().filter(forF), late = rs.filter(routineLate);
 const book = pages().find(p => p.kind === 'housebook');
 const tabs = [['jobs', 'house', 'By date', 'cal'], ['chores', 'chores', 'By room', 'home'], ['time', 'house-time', 'By time', 'clock']];
 return `<div class="headrow"><h1 id="screen-title" tabindex="-1">Home</h1><button type="button" class="btn sm primary" data-act="${U.houseTab === 'jobs' ? 'new-routine' : 'new-chore'}">${icon('plus', 16)} Job</button></div>
<p class="lede">${rs.length} recurring ${rs.length === 1 ? 'job' : 'jobs'}${late.length ? ` · <span class="late">${late.length} overdue</span>` : ''}</p>
<div class="filters">${whoFilter()}<div class="seg" role="group" aria-label="Home view">${tabs.map(([id, v, label, ic]) => `<button type="button" data-act="nav" data-v="${v}" aria-pressed="${U.houseTab === id}">${icon(ic, 16)}${label}</button>`).join('')}</div></div>
${!routines().length ? `<div class="empty" style="margin-top:16px">No house jobs yet. <button type="button" class="btn primary wide" data-act="routines-suggest">Add ${SUGGESTED_ROUTINES.length} common homeowner jobs</button><p class="note">HVAC filter, smoke alarms, gutters, water heater, dryer vent and more, spread over the next few weeks. Delete any you don’t need.</p></div>` : !rs.length ? '<p class="empty">No jobs for this person.</p>' : U.houseTab === 'jobs' ? homeDates(rs) : viewChores(rs, U.houseTab)}
<div class="home-tools">
<button type="button" class="menu-row" data-act="${book ? 'open-rec' : 'house-book'}"${book ? ` data-id="${book.id}"` : ''}>${icon('book', 19)}${book ? 'House book' : 'Create house book'}${icon('chevron', 16)}</button>
<button type="button" class="menu-row" data-act="nav" data-v="projects">${icon('folder', 19)}Projects${icon('chevron', 16)}</button></div>
${U.houseTab === 'jobs' || !rs.length ? homePoints() : ''}`;
}
function homeDates(rs) {
 const late = rs.filter(routineLate), future = rs.filter(r => !routineLate(r)), limit = addDays(today(), 14);
 const soon = future.filter(r => r.next && r.next <= limit), later = future.filter(r => !r.next || r.next > limit);
 return `${late.length ? section('Late', cards(late.map(r => ({ k: 'routine', r })), { late: true }), late.length) : ''}
${soon.length ? section('Next two weeks', cards(soon.map(r => ({ k: 'routine', r }))), soon.length) : ''}
${later.length ? section('Later', cards(later.map(r => ({ k: 'routine', r }))), later.length) : ''}`;
}
function homePoints() {
 return (pointsOn() ? pointsPanel() : '') + `<details class="more" data-disclosure="points"><summary>Points settings</summary>${pointsSettings()}</details>`;
}

/* ================= Chores ================= */
const stateTag = s => `<span class="cst st-${s}">${icon(s === 'ok' ? 'M6 12.5l4 4 8-9' : 'clock', 14)}${CHORE_STATE[s]}</span>`;
function choreCard(r) {
 const s = choreState(r), late = s === 'late', e = effortOf(r);
 const who = takesTurns(r) ? turnText(r) : unassigned(r) ? 'Anyone can take it' : 'Taken by ' + whoText(r.who);
 return `<li class="card ${whoCls(r.who)} chore"><button type="button" class="tick" data-act="routine-done" data-id="${r.id}" aria-label="Done: ${esc(r.title)}">${TICK}</button><button type="button" class="body" data-act="open-rec" data-id="${r.id}"><span class="ttl" dir="auto">${esc(r.title)}</span><span class="sub">${stateTag(s)} · ${r.next ? (late ? 'was due ' : 'next ') + esc(dayLabel(r.next)) : 'no date'}${r.lastDone ? ' · last ' + esc(dayLabel(r.lastDone)) + (r.lastBy ? ' by ' + esc(pName(r.lastBy)) : '') : ''} · ${esc(who)} · ${e ? esc(EFFORT[e][0]) + (pointsOn() ? ', ' + effortPts(r) + (effortPts(r) === 1 ? ' point' : ' points') : '') : 'Effort not set'}</span></button>${owners(r.who)}${unassigned(r) || late ? `<span class="minis">${unassigned(r) && HOME.people.length > 1 ? `<button type="button" class="mini" data-act="chore-take" data-id="${r.id}">I’ll take it</button>` : ''}${late ? `<button type="button" class="mini" data-act="routine-snooze" data-id="${r.id}">Push a week</button>` : ''}</span>` : ''}</li>`;
}
const AWARD_KIND = { routine: 'Chore', task: 'Task', goal: 'Goal', habit: 'Habit', reset: 'Weekly review' };
function pointsPanel() {
 const w = thisWeek(), aw = awardsIn(w), n = weekPoints(w), tg = targetFor(w), done = n >= tg;
 const past = [1, 2, 3, 4].map(i => addDays(w, -7 * i)).filter(x => awardsIn(x).length);
 return `<section class="hero p2 meter"><div class="for">${icon('star', 18)} This week, together</div><div class="ttl">${n} of ${tg} points</div><div class="sub">${done ? 'You reached this week’s target. Well done, everyone.' : (tg - n) + ' more to reach this week’s target.'}</div><div class="bar" role="progressbar" aria-label="Points this week" aria-valuemin="0" aria-valuemax="${tg}" aria-valuenow="${n}" aria-valuetext="${n} of ${tg} points"><span style="width:${Math.min(100, Math.round(n / tg * 100))}%"></span></div></section>
<details class="more"><summary>What counted this week (${aw.length})</summary>${aw.length ? `<ul class="rows">${aw.map(a => `<li><div class="rb">${a.kind === 'reset' ? 'Weekly review' : esc(a.title || AWARD_KIND[a.kind])}<small>${a.kind === 'reset' ? '' : esc(AWARD_KIND[a.kind] || 'Done') + ' · '}${esc(dayLabel(a.day))} · ${esc(pName(a.by))}</small></div><span class="amt">+${awardPts(a)}</span></li>`).join('')}</ul>` : '<p class="note">Nothing yet. Chores, tasks, goals, habit check-ins and the weekly review all count.</p>'}</details>
${past.length ? `<p class="note">${past.map(x => `Week of ${esc(shortDate(x))}: ${weekPoints(x)} of ${targetFor(x)}${weekPoints(x) >= targetFor(x) ? ', target reached' : ''}`).join(' · ')}</p>` : ''}`;
}
function pointsSettings() {
 if (!pointsOn()) return `<h2>Points</h2><p class="note" style="margin-top:0">Optional. Chores, tasks, goals, habit check-ins and the weekly review add up to one weekly total for the whole household, toward a target you choose. Nobody is ranked, and missed days cost nothing.</p><div class="btns"><button type="button" class="btn" data-act="points-on" data-id="1">${icon('star', 18)} Turn on points</button></div>`;
 const w = thisWeek(), nx = addDays(w, 7), step = week => `<div class="tgt"><span>${week === w ? 'This week' : 'Next week'}</span><button type="button" class="round sm" data-act="points-target" data-id="${week}" data-q="-1" aria-label="Lower the target for ${week === w ? 'this' : 'next'} week"${targetFor(week) <= 1 ? ' disabled' : ''}>−</button><b>${targetFor(week)}</b><button type="button" class="round sm" data-act="points-target" data-id="${week}" data-q="1" aria-label="Raise the target for ${week === w ? 'this' : 'next'} week">+</button></div>`;
 return `<h2>Weekly target</h2>${step(w)}${step(nx)}<p class="note">Small, medium and large chores count 1, 2 and 3 points; anything else you finish counts 1. Skipping or swapping a turn counts nothing.</p><div class="btns"><button type="button" class="btn" data-act="points-on" data-id="0">Turn off points</button></div>`;
}
function viewChores(rs = routines().filter(forF), tab = 'chores') {
 const t = today();
 if (tab === 'time') {
  const mins = U.choreMin || 10, sug = choreSuggest(rs, mins, t);
  return `<h2>How much time do you have?</h2><div class="seg" role="group" aria-label="Time you have" style="margin-top:0">${[[10, '10 minutes'], [30, '30 minutes'], [60, 'An hour']].map(([m, l]) => `<button type="button" data-act="chore-min" data-id="${m}" aria-pressed="${mins === m}">${l}</button>`).join('')}</div>${sug.length ? `<ul class="cards">${sug.map(choreCard).join('')}</ul>` : `<p class="empty">${rs.some(r => choreState(r, t) !== 'ok') ? `Nothing overdue or due soon fits in ${mins === 60 ? 'an hour' : mins + ' minutes'}. Pick more time, or set the effort on your jobs.` : 'Nothing is overdue or due soon. Enjoy the time.'}</p>`}${homePoints()}`;
 }
 const shown = U.choreQuick ? rs.filter(r => effortOf(r) === 'small') : rs;
 const rooms = choreRooms(shown, t);
 return `<h2><span>Rooms</span><button type="button" class="linkish" data-act="chore-quick" aria-pressed="${!!U.choreQuick}">${U.choreQuick ? 'Show all jobs' : 'Quick jobs only'}</button></h2>
${rooms.length ? rooms.map(g => `<section class="room"><h2><span>${esc(g.room || 'No room set')}</span>${stateTag(g.state)}<button type="button" class="linkish" data-act="new-chore" data-id="${esc(g.room)}" aria-label="Add a chore${g.room ? ' to ' + esc(g.room) : ''}">${icon('plus', 16)} Add</button></h2><ul class="cards">${g.jobs.map(choreCard).join('')}</ul></section>`).join('') : '<p class="empty">No quick jobs. Set a job’s effort to Small to see it here.</p>'}${homePoints()}`;
}

/* ================= Bills ================= */
const COMMON_BILLS = ['Mortgage', 'Electric', 'Water', 'Gas', 'Internet', 'Phones', 'Car insurance', 'Home insurance', 'Property tax', 'Trash', 'Streaming'];
function viewMoney() {
 const t = today(), bs = bills();
 const open = bs.filter(b => !b.paidFor), late = open.filter(billLate), d30 = open.filter(b => b.due && b.due <= addDays(t, 30));
 const rest = open.filter(b => !billLate(b));
 const paid = bs.flatMap(b => (b.history || []).map(h => ({ b, h }))).sort((a, b) => b.h.d.localeCompare(a.h.d)).slice(0, 12);
 const monthly = bs.filter(b => b.repeat && !b.paidFor).reduce((s, b) => s + (+b.amount || 0) * ({ monthly: 1, quarterly: 1 / 3, semiannual: 1 / 6, yearly: 1 / 12, biweekly: 26 / 12, weekly: 52 / 12 }[b.repeat] || 0), 0);
 const budget = goals().find(g => /budget/i.test(g.title) && g.cadence);
 return `<div class="headrow"><h1 id="screen-title" tabindex="-1">Bills</h1><button type="button" class="btn sm primary" data-act="new-bill">${icon('plus', 16)} Bill</button></div>
<section class="hero p1"><div class="for">${icon('bill', 18)} Due in the next 30 days</div><div class="ttl">${money(d30.reduce((s, b) => s + (+b.amount || 0), 0))}</div><div class="sub">${d30.length} ${d30.length === 1 ? 'bill' : 'bills'}${monthly ? ' · about ' + money(monthly) + ' a month in recurring bills' : ''}</div>${budget ? `<div class="chips"><button type="button" class="chip${doneNow(budget) ? '' : ' ghost'}" data-act="habit" data-id="${budget.id}">${doneNow(budget) ? 'Budget check-in done' : 'Do this week’s budget check-in'}</button></div>` : ''}</section>
${late.length ? section('Late', cards(late.map(r => ({ k: 'bill', r })), { late: true }), late.length) : ''}
${section('To pay', rest.length ? cards(rest.map(r => ({ k: 'bill', r }))) : '<p class="empty">Nothing to pay.</p>', rest.length || null)}
${!bs.length ? `<p class="note">Quick add:</p><div class="chipsrow">${COMMON_BILLS.map(n => `<button type="button" class="pillbtn" data-act="new-bill" data-id="${n}">${n}</button>`).join('')}</div>` : `<div class="chipsrow">${COMMON_BILLS.filter(n => !bs.some(b => b.title === n)).slice(0, 6).map(n => `<button type="button" class="pillbtn" data-act="new-bill" data-id="${n}">+ ${n}</button>`).join('')}</div>`}
${paid.length ? section('Paid recently', `<ul class="rows">${paid.map(({ b, h }) => `<li><span class="kind p1" style="width:40px;height:40px">${shape(h.by, 18)}</span><div class="rb"><b>${esc(b.title)}</b><small>${esc(shortDate(h.d))}${h.by ? ' · paid by ' + esc(pName(h.by)) : ''}</small></div><span class="amt">${money(h.amt)}</span></li>`).join('')}</ul>`) : ''}
<p class="note">This tracks bills. It never connects to a bank or pays anything.</p>`;
}
