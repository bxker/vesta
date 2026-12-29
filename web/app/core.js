'use strict';
/* ================= basics ================= */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const pd = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ymd(d); };
const addMonths = (s, n, anchorDay) => { const d = pd(s); const day = anchorDay || d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return ymd(d); };
const diffDays = (a, b) => Math.round((pd(a) - pd(b)) / 864e5);
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], WDL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MOL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const shortDate = s => { if (!s) return ''; const d = pd(s); return `${WD[d.getDay()]} ${MO[d.getMonth()]} ${d.getDate()}${d.getFullYear() !== new Date().getFullYear() && d.getFullYear() !== new Date().getFullYear() + 1 ? ', ' + d.getFullYear() : ''}`; };
const dayLabel = s => { const d = diffDays(s, today()); return d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : d === -1 ? 'Yesterday' : shortDate(s); };
const hm = s => { if (!s) return ''; const [h, m] = s.split(':').map(Number); return `${h % 12 || 12}:${pad(m)}${h < 12 ? 'am' : 'pm'}`; };
const startOfWeek = s => { const d = pd(s); return addDays(s, -((d.getDay() + 6) % 7)); };
const uid = p => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const money = c => { c = Math.round(Number(c) || 0); return (c < 0 ? '-' : '') + '$' + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }); };
const parseMoney = s => Math.round(parseFloat(String(s || '').replace(/[^0-9.]/g, '')) * 100) || 0;
const quarterOf = s => { const d = pd(s); return { y: d.getFullYear(), q: Math.floor(d.getMonth() / 3) + 1 }; };
const qRange = (y, q) => [`${y}-${pad(q * 3 - 2)}-01`, ymd(new Date(y, q * 3, 0))];

/* ================= icons ================= */
const I = {
 down: 'M6 9l6 6 6-6', dots: 'M5 12h.5M12 12h.5M19 12h.5',
 tune: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
 check: 'M4 12l5 5L20 6', left: 'M15 6l-6 6 6 6',
 chevron: 'M9 6l6 6-6 6', arrow: 'M4 12h16m-6-6 6 6-6 6', enter: 'M20 5v8H4m5-5-5 5 5 5',
 pin: 'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0z M14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
 today: 'M12 3v2M12 19v2M5 12H3M21 12h-2M6 6l1.4 1.4M16.6 16.6L18 18M6 18l1.4-1.4M16.6 7.4L18 6M12 8a4 4 0 1 1 0 8a4 4 0 1 1 0-8z',
 cal: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2M3 10h18M8 3v4M16 3v4M8 15h2', list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
 task: 'M9 12l2 2 4-4 M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18z',
 goal: 'M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18z M12 8a4 4 0 1 1 0 8a4 4 0 1 1 0-8z M12 11.5v1',
 meal: 'M7 3v8a2 2 0 0 0 4 0V3 M9 11v10 M16 3c-2 2-2 6 0 8v10', page: 'M6 3h9l4 4v14H6z M14 3v5h5 M9 13h6 M9 17h4', folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', tag: 'M3 11V4a1 1 0 0 1 1-1h7l10 10-8 8z M7.5 7.5h.01', grid: 'M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z', rows: 'M4 6h16 M4 12h16 M4 18h16',
 more: 'M5 5h5v5H5z M14 5h5v5h-5z M5 14h5v5H5z M14 14h5v5h-5z', home: 'M3 11l9-7 9 7M5 10v10h14V10',
 plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6L6 18', flag: 'M5 21V4 M5 4h11l-2 4 2 4H5',
 repeat: 'M4 12a8 8 0 0 1 14-5l2 2 M20 4v5h-5 M20 12a8 8 0 0 1-14 5l-2-2 M4 20v-5h5',
 cart: 'M4 6h2l2 10h10l2-7H7 M10 20h.01 M17 20h.01', bag: 'M5 8h14l-1 13H6z M9 8V6a3 3 0 0 1 6 0v2',
 heart: 'M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z',
 plane: 'M2 16l20-8-5 12-4-5z M13 15l-3 5', leaf: 'M5 19C5 9 11 4 20 4c0 9-5 15-15 15z M5 19l8-8',
 coin: 'M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18z M15 9c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2s1.3 1.7 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.5-.5-3-1.5 M12 6v1.5 M12 16.5V18',
 people: 'M9 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7z M2.5 20a6.5 6.5 0 0 1 13 0 M16 11a3 3 0 1 0-1-5.8 M17.5 20h4a5.5 5.5 0 0 0-4.5-5.4',
 case: 'M4 8h16v11H4z M9 8V5h6v3 M4 13h16', star: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5l-5.3 2.9 1.2-6-4.5-4.1 6-.7z',
 dl: 'M12 4v11 M7 10l5 5 5-5 M5 20h14', ul: 'M12 20V9 M7 14l5-5 5 5 M5 4h14',
 tool: 'M14 4l6 6-9 9H5v-6z', book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z M4 19V5',
 project: 'M3 21h18 M5 21V9l7-5 7 5v12 M9 21v-6h6v6', bill: 'M4 6h16v12H4z M4 10h16 M8 15h3',
 activity: 'M3 12h4l3-8 4 16 3-8h4', link: 'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1 M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1',
 reset: 'M4 12a8 8 0 1 0 2.5-5.8 M4 4v4h4', search: 'M11 4a7 7 0 1 1 0 14a7 7 0 1 1 0-14z M20 20l-4-4',
 pack: 'M6 7h12l1 13H5z M9 7V5h6v2 M9 11h6', recipe: 'M6 3h12v18H6z M9 7h6 M9 11h6 M9 15h3',
 milk: 'M8 8l2-4h4l2 4v12H8z M8 8h8 M11 12h2', egg: 'M12 3c-3.5 0-6 6-6 10a6 6 0 0 0 12 0c0-4-2.5-10-6-10z',
 bread: 'M4 11c0-4 16-4 16 0c0 1.2-.8 2-2 2v7H6v-7c-1.2 0-2-.8-2-2z', cup: 'M5 8h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z M16 10h2a2 2 0 0 1 0 4h-2',
 drop: 'M12 3c3 5 6 8 6 12a6 6 0 0 1-12 0c0-4 3-7 6-12z', bolt: 'M13 2L5 13h6l-1 9 8-11h-6z', apple: 'M12 7c-4-3-8 0-7 5c1 6 4 9 7 8c3 1 6-2 7-8c1-5-3-8-7-5z M12 7c0-2 1-4 3-5',
 fish: 'M3 12c3-5 10-6 14 0c-4 6-11 5-14 0z M17 12l4-3v6z', snow: 'M12 2v20 M3.3 7l17.4 10 M3.3 17l17.4-10',
 meat: 'M15 4a5 5 0 0 1 4 8l-6 6a4 4 0 0 1-6-6l6-6a5 5 0 0 1 2-2z M6 18l-2 2', soap: 'M9 10h6v11H9z M10.5 10V7h3v3 M12 7V4h4',
 can: 'M7 5h10v14H7z M7 9h10 M7 15h10', clock: 'M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18z M12 7v5l3 2', photo: 'M4 6h16v13H4z M8 11a2 2 0 1 0 0-4 M4 17l5-5 4 4 3-3 4 4',
 broom: 'M15 3l-4 8 M7 11h8l1.5 10h-11z M10 15v6 M13 15v6', snooze: 'M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18z M9 9h6l-6 6h6', undo: 'M9 14L4 9l5-5 M4 9h11a5 5 0 0 1 0 10h-3'
};
// k is a name from I, or a path written in code. Anything else, like an icon name someone saved
// on a note, gets the note icon: it goes into an attribute, so it must never carry markup.
const iconPath = k => Object.prototype.hasOwnProperty.call(I, k) ? I[k] : typeof k === 'string' && /^[MmLlHhVvCcSsQqTtAaZz0-9 .,-]+$/.test(k) && /^[Mm]/.test(k) ? k : I.page;
const icon = (k, sz) => `<svg viewBox="0 0 24 24"${sz ? ` width="${sz}" height="${sz}"` : ''} fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${iconPath(k)}"/></svg>`;
const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 12.5l4 4 8-9"/></svg>';
const SHAPES = ['M12 2a10 10 0 1 1 0 20a10 10 0 1 1 0-20z', 'M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5z', 'M12 2.5c.6 0 1.1.3 1.4.8l8.3 15.2c.6 1.1-.2 2.5-1.4 2.5H3.7c-1.2 0-2-1.4-1.4-2.5l8.3-15.2c.3-.5.8-.8 1.4-.8z', 'M12 2a5 5 0 0 1 5 5a5 5 0 0 1 0 10a5 5 0 0 1-10 0a5 5 0 0 1 0-10a5 5 0 0 1 5-5z', 'M12 2l3 7h7l-5.5 4.5 2 7.5L12 17l-6.5 4 2-7.5L2 9h7z'];
const COLOR_NAMES = ['aqua circle', 'orange square', 'green triangle', 'yellow flower', 'blue star'];

/* ================= types ================= */
const AREAS = { Health: [2, 'leaf'], Travel: [0, 'plane'], Hobbies: [3, 'star'], Finance: [3, 'coin'], Relationships: [1, 'heart'], Career: [4, 'case'], Home: [1, 'home'] };
const areaCls = a => 'p' + ((AREAS[a] || [4])[0]);
const areaIcon = a => (AREAS[a] || [0, 'goal'])[1];
const STATUS = ['Backlog', 'Planned', 'In progress', 'Done'];
const PSTATUS = ['Idea', 'Planning', 'In progress', 'On hold', 'Done'];
const CAD = ['', 'Daily', 'Weekly', 'Biweekly', 'Monthly', 'Quarterly'];
const TYPE = { task: ['Task', 'task', 'p4'], event: ['Event', 'cal', 'p0'], item: ['List item', 'cart', 'p2'], list: ['List', 'list', 'p2'], goal: ['Goal', 'goal', 'p4'], meal: ['Dinner', 'meal', 'p3'], page: ['Note', 'page', 'p1'], routine: ['House job', 'tool', 'p2'], bill: ['Bill', 'bill', 'p1'], project: ['Project', 'project', 'p3'], trip: ['Trip', 'plane', 'p0'], pack: ['Packing item', 'pack', 'p0'], recipe: ['Recipe', 'recipe', 'p3'] };
const tName = k => (TYPE[k] || ['Item'])[0];
const recordName = r => r.type === 'goal' && r.cadence ? 'Habit' : tName(r.type);
const tIcon = k => (TYPE[k] || [0, 'page'])[1];
const tCls = r => r.type === 'goal' ? areaCls(r.category) : (TYPE[r.type] || [0, 0, 'pn'])[2];
const LINKABLE = ['task', 'event', 'goal', 'project', 'trip', 'bill', 'routine', 'page', 'recipe', 'list', 'meal'];

/* ================= store ================= */
const R = new Map();
let lastSave = Promise.resolve(); // the newest put()'s write, for a caller that must know it landed (notes.js)
let RGEN = 0; // goes up when R changes, for what is worked out from all of it (wikiIndex)
let HOME = { name: 'Our home', people: [{ id: 'p1', name: 'Person 1', c: 2 }, { id: 'p2', name: 'Person 2', c: 0 }] };
let homeSaved = false; // home/settings exists in the store (until then HOME is the default above)
const LOGS = new Map();
let DB = null, ASSETS = null, mode = 'connecting', loaded = false, homeLoaded = false, stale = false, loadTimer = null, readOnly = false;
const LKEY = 'vesta.local';
const queues = new Map();
let writing = 0; // writes not finished yet: a reload would lose them
function enqueue(path, fn) { writing++; const prev = queues.get(path) || Promise.resolve(); const next = prev.then(fn, fn); const done = () => { writing--; }; next.then(done, done); queues.set(path, next.catch(() => {})); return next; }
function saveLocal() { try { localStorage.setItem(LKEY, JSON.stringify({ home: HOME, items: [...R.values()], logs: [...LOGS.values()] })); } catch (e) {} }
function loadLocal() { try { const j = JSON.parse(localStorage.getItem(LKEY) || 'null'); if (j) { if (j.home) { HOME = j.home; homeSaved = true; } (j.items || []).forEach(r => R.set(r.id, r)); (j.logs || []).forEach(l => LOGS.set(l.id, l)); } } catch (e) {} }
function writeErr(e) {
 const c = e && e.code;
 if (c === 'invalid_argument') { readOnly = true; toast('Your access lets you look, but not save changes.'); }
 else if (c === 'quota_exceeded') toast('The shared space is full. Delete some old items to save new ones.');
 else toast('Couldn’t save that change. Check your connection and try again.');
 render();
}
const clean = rec => { const b = { ...rec }; delete b.id; return b; };
function put(rec, verb, detail) {
 if (readOnly) { toast('Your access doesn’t allow changes.'); return rec; }
 const prev = R.get(rec.id);
 rec = { ...rec, updatedAt: Date.now(), by: me() };
 if (!prev && !rec.createdBy) rec.createdBy = me();
 R.set(rec.id, rec); RGEN++;
 if (verb !== false) logAct(verb || (prev ? 'edited' : 'added'), rec, detail);
 render();
 if (DB) (lastSave = enqueue('items/' + rec.id, () => DB.doc('items/' + rec.id).set(clean(rec)))).catch(writeErr); else { saveLocal(); lastSave = Promise.resolve(); }
 return rec;
}
function patch(id, ch, verb, detail) { const r = R.get(id); if (r) return put({ ...r, ...ch }, verb, detail); }
function del(id, quiet) {
 if (readOnly) return; const r = R.get(id); if (!r) return; R.delete(id); RGEN++;
 if (!quiet) logAct('deleted', r, '', r);
 render();
 if (DB) enqueue('items/' + id, () => DB.doc('items/' + id).delete()).catch(writeErr); else saveLocal();
 return r;
}
function saveHome(h, verb) {
 HOME = h; homeSaved = true; render();
 if (verb) logAct(verb, { id: 'home', type: 'home', title: h.name || 'Our home' });
 if (DB) enqueue('home/settings', () => DB.doc('home/settings').set(JSON.parse(JSON.stringify(h)))).catch(writeErr); else saveLocal();
}

/* ================= audit log: one document per person per day ================= */
function logAct(a, rec, d, snap) {
 if (!rec) return;
 const who = me() || 'x', day = today(), id = day + '_' + who;
 const cur = LOGS.get(id) || { id, day, who, entries: [] };
 const entries = cur.entries.slice();
 const last = entries[entries.length - 1], now = Date.now();
 const e = { t: now, a, k: rec.type, id: rec.id, title: String(rec.title || '').slice(0, 120) };
 if (d) e.d = String(d).slice(0, 160);
 if (snap) e.snap = clean(snap);
 if (last && a === 'edited' && last.a === 'edited' && last.id === rec.id && now - last.t < 10 * 60e3) entries[entries.length - 1] = { ...last, t: now, d: e.d || last.d };
 else entries.push(e);
 while (entries.length > 250) entries.shift();
 const doc = { ...cur, entries };
 LOGS.set(id, doc);
 if (DB) enqueue('log/' + id, () => DB.doc('log/' + id).set(clean(doc))).catch(() => {}); else saveLocal();
}
const allLog = () => [...LOGS.values()].flatMap(l => (l.entries || []).map(e => ({ ...e, who: l.who }))).sort((a, b) => b.t - a.t);

/* ================= connect ================= */
async function connect() {
 const cu = n => (window.claude && claude.use ? claude.use(n).then(x => x, () => null) : Promise.resolve(null));
 let db = null;
 try { db = await cu('db'); } catch (e) { db = null; }
 cu('assets').then(a => { ASSETS = a; });
 loadZone();
 if (!db) { mode = 'local'; loadLocal(); loaded = homeLoaded = true; resolveMe(); repairTurns(); render(); return; }
 DB = db; mode = 'shared';
 loadTimer = setTimeout(() => { stale = true; render(); }, 10000);
 db.collection('items').onSnapshot(snap => {
  for (const ch of snap.docChanges()) {
   if (ch.type === 'removed') R.delete(ch.doc.id);
   else R.set(ch.doc.id, { ...ch.doc.data(), id: ch.doc.id });
  }
  RGEN++;
  if (!snap.metadata.fromCache) { loaded = true; stale = false; clearTimeout(loadTimer); }
  else if (snap.size) loaded = true;
  inferPeople(); resolveMe(); repairTurns(); render();
 }, e => { clearTimeout(loadTimer); stale = true; loaded = true; if (e && e.code === 'revoked') mode = 'gone'; render(); });
 db.doc('home/settings').onSnapshot(s => {
  if (s.exists) { const d = s.data(); if (d && Array.isArray(d.people)) { HOME = JSON.parse(JSON.stringify(d)); homeSaved = true; if (typeof ACCOUNT !== 'undefined') ACCOUNT.named(HOME.name); } }
  if (!s.metadata.fromCache) homeLoaded = true;
  inferPeople(); resolveMe(); repairTurns(); render();
 }, () => { homeLoaded = true; });
 db.collection('log').where('day', '>=', addDays(today(), -60)).onSnapshot(snap => {
  for (const ch of snap.docChanges()) { if (ch.type === 'removed') LOGS.delete(ch.doc.id); else { const d = ch.doc.data(); const mine = LOGS.get(ch.doc.id); if (!mine || !ch.doc.metadata.hasPendingWrites) LOGS.set(ch.doc.id, { ...d, id: ch.doc.id }); } }
  if (!homeSaved) { inferPeople(); resolveMe(); render(); } else if (U.view === 'activity') render();
 }, () => {});
}

/* ================= people & identity ================= */
let ME = VESTA.person || null; // who this account is in the household, kept on the server
const savedMe = () => VESTA.person || null;
// A store that has items but never saved its people: take them from the ids the data uses,
// so nothing assigned earlier loses its person.
function inferPeople() {
 if (homeSaved || !homeLoaded || !loaded) return;
 const ids = new Set(); const add = x => { if (typeof x === 'string' && /^[a-z][\w-]*$/i.test(x) && x !== 'p1' && x !== 'p2') ids.add(x); };
 for (const r of R.values()) if (Array.isArray(r.who)) r.who.forEach(add);
 for (const l of LOGS.values()) add(l.who);
 add(savedMe());
 if (!ids.size) return;
 const people = [...ids].sort().slice(0, 6).map((id, i) => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1), c: [2, 0, 1, 3, 4][i % 5] }));
 if (people.length === 1) people.push({ id: 'p2', name: 'Person 2', c: 0 });
 HOME = { ...HOME, people };
}
function resolveMe() { ME = savedMe(); if (ME && !person(ME)) ME = null; }
const me = () => ME || (HOME.people[0] || {}).id || '';
const needsClaim = () => homeLoaded && loaded && mode === 'shared' && !readOnly && !ME;
const person = id => HOME.people.find(p => p.id === id);
const pName = id => (person(id) || {}).name || 'Someone';
const pc = id => { const p = person(id); return p ? 'p' + (p.c % 5) : 'pn'; };
function shape(id, size, label) {
 const p = person(id); const a = label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"';
 if (!p) return `<svg class="shape" width="${size}" height="${size}" viewBox="0 0 24 24" ${a}><circle cx="12" cy="12" r="9" fill="none" stroke="var(--ink2)" stroke-width="2" stroke-dasharray="3.5 3"/></svg>`;
 return `<svg class="shape p${p.c % 5}" width="${size}" height="${size}" viewBox="0 0 24 24" ${a}><path d="${SHAPES[p.c % 5]}" fill="var(--pc)"/></svg>`;
}
const whoList = w => (Array.isArray(w) && w.length ? w : HOME.people.map(p => p.id)).filter(id => person(id));
const isEveryone = w => whoList(w).length >= HOME.people.length;
const whoCls = w => { const l = whoList(w); return l.length === 1 ? pc(l[0]) : 'pn'; };
const whoText = w => isEveryone(w) && HOME.people.length > 1 ? (HOME.people.length > 2 ? 'Everyone' : 'Both of us') : whoList(w).map(id => id === me() && ME ? 'You' : pName(id)).join(' & ');
const shapes = (w, sz) => whoList(w).map(id => shape(id, sz)).join('');
const forWho = (r, who) => who === 'all' || whoList(r.who).includes(who);
const forF = r => forWho(r, U.who);

/* ================= queries ================= */
const of = t => { const out = []; for (const r of R.values()) if (r.type === t) out.push(r); return out; };
const goals = () => of('goal');
const lists = () => of('list').sort((a, b) => (a.order || 0) - (b.order || 0));
// A simple list has nothing to tick off. Ticks from when it was a checklist are kept but ignored.
const isPlainList = l => !!l && l.kind === 'plain';
const itemsOf = lid => { const plain = isPlainList(R.get(lid)); return of('item').filter(i => i.list === lid).sort((a, b) => (plain ? 0 : (a.done ? 1 : 0) - (b.done ? 1 : 0)) || (a.order || 0) - (b.order || 0)); };
const countOf = l => isPlainList(l) ? itemsOf(l.id).length : itemsOf(l.id).filter(i => !i.done).length;
const pages = () => of('page').sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
const tasks = () => of('task');
const openTasks = () => tasks().filter(t => !t.done);
const routines = () => of('routine').sort((a, b) => (a.next || '9').localeCompare(b.next || '9'));
const bills = () => of('bill').sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
const projects = () => of('project').sort((a, b) => (a.status === 'Done') - (b.status === 'Done') || (a.due || '9').localeCompare(b.due || '9'));
const trips = () => of('trip').sort((a, b) => (a.start || '9').localeCompare(b.start || '9'));
// Lists from before there was a choice have no kind, and go by their name.
const groceryName = t => /groc|food|super|market|costco/i.test(t || '');
const isGroceryList = l => !!l && !isPlainList(l) && (l.kind === 'grocery' || (!l.kind && groceryName(l.title)));
const shoppingLists = () => lists().filter(isGroceryList);
function groceryList() {
 const shopping = shoppingLists();
 return shopping.find(l => l.id === U.shoppingId) || shopping[0] || lists().find(l => !isPlainList(l));
}
const unshoppedMeals = base => of('meal').filter(m => m.date >= base && m.date < addDays(base, 7) && !m.shopped && /[^,\s]/.test(m.ingredients || ''));
function eventOn(e, day) {
 if (!e.date) return false;
 if (e.date === day) return true;
 if (day < e.date || (e.until && day > e.until)) return false;
 if (e.repeat === 'weekly') return diffDays(day, e.date) % 7 === 0;
 if (e.repeat === 'biweekly') return diffDays(day, e.date) % 14 === 0;
 if (e.repeat === 'monthly') return pd(day).getDate() === pd(e.date).getDate();
 if (e.repeat === 'semiannual') {
  const start = pd(e.date), target = pd(day);
  const months = 12 * (target.getFullYear() - start.getFullYear()) + target.getMonth() - start.getMonth();
  return months % 6 === 0 && addMonths(e.date, months) === day;
 }
 if (e.repeat === 'yearly') return day.slice(5) === e.date.slice(5);
 return false;
}
const taskLate = t => (!t.done && !!t.due && t.due < today()) || waitLate(t);
const routineLate = r => r.next && r.next < today();
const billLate = b => !b.paidFor && b.due && b.due < today() && !b.autopay;
function itemsOn(day, who = U.who) {
 const out = [], t = today();
 for (const e of of('event')) if (eventOn(e, day) && forWho(e, who)) out.push({ k: 'event', r: e, t: e.start || '', title: e.title, who: e.who });
 for (const k of tasks()) if (!k.done && k.due === day && forWho(k, who)) out.push({ k: 'task', r: k, t: k.time || '97', title: k.title, who: k.who });
 for (const r of routines()) if (r.next === day && forWho(r, who)) out.push({ k: 'routine', r, t: '96', title: r.title, who: r.who });
 for (const b of bills()) if (b.due === day && forWho(b, who)) out.push({ k: 'bill', r: b, t: '95', title: b.title, who: b.who });
 for (const g of goals()) if (!g.cadence && g.due === day && g.status !== 'Done' && forWho(g, who)) out.push({ k: 'goal', r: g, t: '98', title: g.title, who: g.who });
 for (const m of of('meal')) if (m.date === day && (who === 'all' || !m.cook || m.cook === who)) out.push({ k: 'meal', r: m, t: '18:30z', title: m.title, who: m.cook ? [m.cook] : [] });
 for (const tr of trips()) if (tr.start && tr.start <= day && day <= (tr.end || tr.start) && forWho(tr, who)) out.push({ k: 'trip', r: tr, t: '00', title: tr.title, who: tr.who });
 return out.sort((a, b) => a.t.localeCompare(b.t));
}

/* ================= links ================= */
const linksOf = r => (Array.isArray(r && r.links) ? r.links : []).filter(id => R.has(id));
// [[id|label]] in any text is a link to that item (editor.js writes them). Which items link to which,
// worked out on the device and kept until something changes.
const WIKI_ID = /\[\[([A-Za-z0-9_-]{1,64})\|/g;
let wikiIdx = null, wikiKey = '';
function wikiIndex() {
 const key = RGEN + ':' + R.size; if (wikiIdx && wikiKey === key) return wikiIdx;
 const m = new Map();
 for (const r of R.values()) for (const t of [r.body, r.notes, r.steps]) if (typeof t === 'string' && t.includes('[[')) for (const x of t.matchAll(WIKI_ID)) {
  if (x[1] === r.id) continue; let s = m.get(x[1]); if (!s) m.set(x[1], s = new Set()); s.add(r.id);
 }
 wikiIdx = m; wikiKey = key; return m;
}
function backlinks(id) {
 const out = [], wiki = wikiIndex().get(id);
 for (const r of R.values()) if (r.id !== id && ((Array.isArray(r.links) && r.links.includes(id)) || r.project === id || r.trip === id || (wiki && wiki.has(r.id)))) out.push(r);
 return out;
}
function related(r) { const ids = new Set(linksOf(r)); backlinks(r.id).forEach(b => ids.add(b.id)); ids.delete(r.id); return [...ids].map(id => R.get(id)).filter(Boolean); }
function subOf(r) {
 if (!r) return '';
 if (r.type === 'event') return dayLabel(r.date) + (r.start ? ' ' + hm(r.start) : '');
 if (r.type === 'task') return r.done ? 'Done' : r.due ? 'Due ' + dayLabel(r.due) + (r.every ? ' · ' + everyText(r) : '') : 'Task';
 if (r.type === 'bill') return money(r.amount) + (r.due ? ' · due ' + dayLabel(r.due) : '');
 if (r.type === 'routine') return 'Every ' + r.every + ' ' + r.unit + (r.next ? ' · next ' + dayLabel(r.next) : '');
 if (r.type === 'goal') return r.category || recordName(r);
 if (r.type === 'trip') return r.start ? shortDate(r.start) : 'Trip';
 if (r.type === 'project') return r.status || 'Project';
 return tName(r.type);
}
function chip(r, removable) {
 return `<span class="lchip ${tCls(r)}"><button type="button" class="lbtn" data-act="open-rec" data-id="${r.id}">${icon(tIcon(r.type))}<span>${esc(r.title || 'Untitled')}</span></button>${removable ? `<button type="button" class="rm" data-act="unlink" data-id="${r.id}" aria-label="Remove link to ${esc(r.title)}">${icon('x', 14)}</button>` : ''}</span>`;
}
function linksBlock(r, title) {
 const out = linksOf(r).map(id => R.get(id)), back = backlinks(r.id).filter(b => !linksOf(r).includes(b.id) && !(['project', 'trip'].includes(r.type) && b.type === 'task' && b.project === r.id) && !(r.type === 'trip' && (b.type === 'pack' || b.trip === r.id)));
 return `<h2><span>${title || 'Linked'}</span><button type="button" class="linkish" data-act="pick-link" data-id="${r.id}">${icon('link', 16)} Link something</button></h2>
<div class="links" data-linkbox="${r.id}">${out.map(x => chip(x, true)).join('')}${back.map(x => chip(x, false)).join('')}${!out.length && !back.length ? '<p class="note" style="margin:0">Nothing linked yet. Link events, tasks, bills, notes and more so they show up together.</p>' : ''}</div>`;
}
const linkBadge = r => { const n = related(r).length; return n ? `<span class="lk">${icon('link')}${n}</span>` : ''; };

/* ================= habits ================= */
function periodKey(cad, day) {
 const d = pd(day);
 if (cad === 'Daily') return day;
 if (cad === 'Weekly') return startOfWeek(day);
 if (cad === 'Biweekly') { const w = startOfWeek(day); const n = Math.floor(diffDays(w, '2026-01-05') / 7); return n % 2 ? addDays(w, -7) : w; }
 if (cad === 'Monthly') return day.slice(0, 7);
 if (cad === 'Quarterly') return d.getFullYear() + '-Q' + (Math.floor(d.getMonth() / 3) + 1);
 return day;
}
function prevPeriod(cad, key) {
 if (cad === 'Daily') return addDays(key, -1);
 if (cad === 'Weekly') return addDays(key, -7);
 if (cad === 'Biweekly') return addDays(key, -14);
 if (cad === 'Monthly') return addMonths(key + '-01', -1).slice(0, 7);
 const [y, q] = key.split('-Q').map(Number); return q > 1 ? `${y}-Q${q - 1}` : `${y - 1}-Q4`;
}
const doneNow = g => !!(g.log || {})[periodKey(g.cadence, today())];
function streak(g) { const log = g.log || {}; let k = periodKey(g.cadence, today()); let n = 0; if (!log[k]) k = prevPeriod(g.cadence, k); while (log[k] && n < 999) { n++; k = prevPeriod(g.cadence, k); } return n; }
const PER = { Daily: 'today', Weekly: 'this week', Biweekly: 'these two weeks', Monthly: 'this month', Quarterly: 'this quarter' };
const UNIT = { Daily: 'day', Weekly: 'week', Biweekly: 'fortnight', Monthly: 'month', Quarterly: 'quarter' };
function lastPeriods(g, n) { const out = []; let k = periodKey(g.cadence, today()); for (let i = 0; i < n; i++) { out.unshift(!!(g.log || {})[k]); k = prevPeriod(g.cadence, k); } return out; }
function goalPct(g) {
 if (g.status === 'Done') return 100;
 if (g.cadence) { const n = Object.keys(g.log || {}).length; const tot = { Daily: 365, Weekly: 52, Biweekly: 26, Monthly: 12, Quarterly: 4 }[g.cadence] || 12; return Math.min(100, Math.round(n / tot * 100)); }
 return Math.max(0, Math.min(100, Number(g.progress) || 0));
}

/* ================= repeating dates ================= */
const stepDate = (s, n, unit) => unit === 'days' ? addDays(s, n) : unit === 'weeks' ? addDays(s, 7 * n) : unit === 'months' ? addMonths(s, n) : addMonths(s, 12 * n);
const BILLREP = { '': 'One-time', monthly: 'Every month', quarterly: 'Every 3 months', semiannual: 'Every 6 months', yearly: 'Every year', biweekly: 'Every 2 weeks', weekly: 'Every week' };
const repeatLabel = key => Object.hasOwn(BILLREP, key) ? BILLREP[key].toLowerCase() : key;
const EVENT_REPEATS = [['', 'Doesn’t repeat'], ...['weekly', 'biweekly', 'monthly', 'semiannual', 'yearly'].map(key => [key, BILLREP[key]])];
const everyText = r => +r.every === 1 ? 'every ' + r.unit.slice(0, -1) : 'every ' + r.every + ' ' + r.unit;
// The next date of a repeating task: the first one after today and after the current date. It counts
// from the date the task was given (from), so a week's delay or a short month never shifts the rest.
function taskNext(k) {
 const n = Math.max(1, +k.every || 1), base = k.from || k.due || today(), after = [k.due || '', today()].sort()[1];
 let i = 0; if (k.unit === 'days' || k.unit === 'weeks') i = Math.max(0, Math.floor(diffDays(after, base) / (n * (k.unit === 'weeks' ? 7 : 1))));
 while (stepDate(base, i * n, k.unit) <= after) i++;
 return stepDate(base, i * n, k.unit);
}
/* ================= tasks waiting on someone ================= */
// While a task waits, due is the follow-up date and its own deadline and time wait in waitDue and
// waitTime. Reminders on the server and on devices then follow the follow-up date by themselves.
const waitState = (k, day = today()) => !k || k.done || !k.waitOn ? '' : k.due && k.due > day ? 'waiting' : 'back';
function waitSaved({ due, time, waitOn, until }) {
 waitOn = String(waitOn || '').trim().slice(0, 60);
 return waitOn ? { waitOn, waitDue: due || '', waitTime: time || '', due: until || addDays(today(), 7), time: '' } : { waitOn: '', waitDue: '', waitTime: '', due: due || '', time: time || '' };
}
// A deadline that passes while the task waits or before its follow-up: no reminder fires for it
// then, so it shows as late.
const waitLate = (k, day = today()) => !!waitState(k, day) && !!k.waitDue && k.waitDue < day;
const waitWarn = (due, until) => due && until && until > due ? `That’s after it’s due (${shortDate(due)}). There’s no reminder for the due date while it waits, and it shows as late once that passes.` : '';
const waitStop = k => k && k.waitOn ? { waitOn: '', waitDue: '', waitTime: '', due: k.waitDue || '', time: k.waitTime || '' } : {};

/* ================= house jobs that take turns ================= */
// turns is the order people take a job in, and who is whoever does the turn now. turnOf is the
// person whose turn it is while someone else does it. A swap is a trade: Ben does Ana's turn now,
// and Ana does Ben's next one, so each keeps the same number of turns. trades holds the swaps still
// to settle: { a, b } means a does b's next turn; open means it was made for the turn now, not done
// yet, and debt is the payback that turn was, which a skip moves on rather than forgives.
// People taken off the household drop out of the order and their trades here, wherever it is read.
const turnOrder = r => [...new Set(Array.isArray(r && r.turns) ? r.turns : [])].filter(id => typeof id === 'string' && person(id));
const takesTurns = r => turnOrder(r).length > 1;
// The first one still in the order after id's place in the saved turns, for someone who has left.
function turnPast(r, id) {
 const raw = Array.isArray(r.turns) ? r.turns : [], o = turnOrder(r), i = raw.indexOf(id);
 if (i < 0) return '';
 for (let n = 1; n <= raw.length; n++) { const x = raw[(i + n) % raw.length]; if (o.includes(x)) return x; }
 return '';
}
function turnHolder(r) {
 const o = turnOrder(r); if (!o.length) return '';
 if (r.turnOf) { if (o.includes(r.turnOf)) return r.turnOf; const p = turnPast(r, r.turnOf); if (p) return p; }
 const raw = Array.isArray(r.who) ? r.who : [], w = raw.filter(id => o.includes(id));
 return w[0] || (raw.length === 1 && turnPast(r, raw[0])) || o[0];
}
const turnAfter = (r, id) => { const o = turnOrder(r); return o.length ? o[(o.indexOf(id) + 1) % o.length] : ''; };
function turnTrades(r) {
 const o = turnOrder(r), ok = t => t && o.includes(t.a) && o.includes(t.b) && t.a !== t.b;
 return (Array.isArray(r && r.trades) ? r.trades : []).filter(ok).map(t => t.open ? { a: t.a, b: t.b, open: true, ...(ok(t.debt) ? { debt: { a: t.debt.a, b: t.debt.b } } : {}) } : { a: t.a, b: t.b });
}
const turnOpen = r => turnTrades(r).find(t => t.open);
function turnDoer(r) { const h = turnHolder(r), o = turnOrder(r), w = (Array.isArray(r.who) ? r.who : []).filter(id => person(id)); return w.length === 1 && (o.includes(w[0]) || r.turnOf) ? w[0] : h; }
// Who does slot s's turn: s, unless someone owes s a turn from a swap.
function turnTo(s, trades) {
 const i = trades.findIndex(t => !t.open && t.b === s);
 return i < 0 ? { who: [s], turnOf: '', trades } : { who: [trades[i].a], turnOf: s, trades: trades.filter((_, j) => j !== i) };
}
// The payback this turn is, if any: someone in the order doing another's turn with no swap open.
function turnDebt(r) {
 const open = turnOpen(r); if (open) return open.debt || null;
 const h = turnHolder(r), d = turnDoer(r);
 return d !== h && turnOrder(r).includes(d) ? { a: d, b: h } : null;
}
// Done: the swap made for this turn is now owed back. Skipped: nobody did it, so a swap made for it
// is off, but a payback it was moves on to the owner's next turn.
const turnDone = r => takesTurns(r) ? turnTo(turnAfter(r, turnHolder(r)), turnTrades(r).map(t => ({ a: t.a, b: t.b }))) : {};
function turnSkip(r) {
 if (!takesTurns(r)) return {};
 const debt = turnDebt(r);
 return turnTo(turnAfter(r, turnHolder(r)), [...turnTrades(r).filter(t => !t.open), ...(debt ? [debt] : [])]);
}
function turnGive(r, id) {
 if (!takesTurns(r) || !turnOrder(r).includes(id)) return {};
 const h = turnHolder(r), open = turnOpen(r), from = open ? open.a : turnDoer(r), kept = turnTrades(r).filter(t => !t.open);
 if (id === from) return { who: [from], turnOf: from === h ? '' : h, trades: kept };
 const debt = turnDebt(r);
 return { who: [id], turnOf: id === h ? '' : h, trades: [...kept, { a: from, b: id, open: true, ...(debt ? { debt } : {}) }] };
}
// What a saved job keeps from its sheet: with an order of two or more, the turn and any swaps stay as
// they are while the people in them are still in the order; else the turn goes to whoever's next.
function turnsSaved(r, turns, who) {
 const now = turnOrder({ turns });
 if (now.length < 2) return { who: now.length ? now : who, turns: [], turnOf: '', trades: [] };
 const next = { ...r, turns: now }, d = turnDoer(next), h = turnHolder(next), trades = turnTrades(next), open = trades.find(t => t.open);
 const keep = (r.turnOf ? now.includes(r.turnOf) : true) && now.includes(d) && (!open || open.b === d);
 if (keep && (d !== h || whoList(r.who).length === 1)) return { who: [d], turns: now, turnOf: d === h ? '' : h, trades };
 return { who: [h], turns: now, turnOf: '', trades: trades.filter(t => !t.open) };
}
// who has to name whoever does the turn, or reminders go to the wrong people. It stops doing so when
// that person leaves the household, or for jobs saved with turns and no one person in who, and a
// swap goes stale when one of its two people leaves. Each device puts it right when it sees this;
// they all write the same value, so it settles at once.
function turnRepair(r) {
 if (!takesTurns(r)) return null;
 const o = turnOrder(r), raw = Array.isArray(r.who) ? r.who : [], trades = turnTrades(r), open = trades.find(t => t.open);
 const whoOk = raw.length === 1 && person(raw[0]) && (o.includes(raw[0]) || (r.turnOf && o.includes(r.turnOf))) && (!r.turnOf || o.includes(r.turnOf)) && (!open || open.b === raw[0]);
 const tradesOk = trades.length === (Array.isArray(r.trades) ? r.trades.length : 0);
 if (whoOk && tradesOk) return null;
 return whoOk ? { trades } : { who: [turnHolder(r)], turnOf: '', trades: trades.filter(t => !t.open) };
}
function repairTurns() {
 if (!loaded || !homeLoaded || !homeSaved || readOnly) return;
 for (const r of routines()) { const ch = turnRepair(r); if (ch) patch(r.id, ch, false); }
}
const moveIn = (list, id, dir) => { const a = list.slice(), i = a.indexOf(id), j = i + dir; if (i < 0 || j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; };
const turnYou = id => id === me() && ME;
const turnName = id => turnYou(id) ? 'Your' : pName(id) + '’s';
const turnWho = id => turnYou(id) ? 'you' : pName(id);
function turnText(r) {
 const h = turnHolder(r), d = turnDoer(r), open = turnOpen(r), nx = (turnDone(r).who || [])[0], slot = turnAfter(r, h);
 const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
 const now = d === h ? turnName(h) + ' turn' : cap(turnWho(d)) + (turnYou(d) ? ' are' : ' is') + ' doing ' + (turnYou(h) ? 'your' : pName(h) + '’s') + ' turn' + (open ? (open.a === h ? ', swapped' : ', swapped with ' + turnWho(open.a)) : '');
 return now + ' · then ' + turnWho(nx) + (nx !== slot ? ' in place of ' + turnWho(slot) : '');
}

/* ================= chores: house jobs by room ================= */
// A chore is a house job: area is its room and effort how big it is. Status is always given in
// words too, so it reads without colour.
const EFFORT = { small: ['Small', 1, 10, 'about 10 minutes'], medium: ['Medium', 2, 30, 'about 30 minutes'], large: ['Large', 3, 60, 'an hour or more'] };
const effortOf = r => r && EFFORT[r.effort] ? r.effort : '';
const effortPts = r => effortOf(r) ? EFFORT[r.effort][1] : 1;
const effortMin = r => effortOf(r) ? EFFORT[r.effort][2] : 30; // not set: taken as medium when suggesting
const ROOMS = ['Kitchen', 'Bathroom', 'Bedroom', 'Living room', 'Laundry', 'Outside'];
const roomOf = r => String((r && r.area) || '').trim();
const CHORE_STATE = { late: 'Overdue', soon: 'Due soon', ok: 'Up to date' }, STATE_RANK = { late: 0, soon: 1, ok: 2 };
// Due soon: today or in the next two days.
const choreState = (r, day = today()) => !r.next ? 'ok' : r.next < day ? 'late' : r.next <= addDays(day, 2) ? 'soon' : 'ok';
const roomState = (jobs, day) => jobs.reduce((w, r) => { const s = choreState(r, day); return STATE_RANK[s] < STATE_RANK[w] ? s : w; }, 'ok');
// Rooms that need attention first, then by name; jobs with no room come last.
function choreRooms(jobs, day = today()) {
 const by = new Map(); for (const r of jobs) { const k = roomOf(r); if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
 return [...by].map(([room, js]) => ({ room, jobs: js.sort((a, b) => (a.next || '9').localeCompare(b.next || '9')), state: roomState(js, day) }))
  .sort((a, b) => (!a.room - !b.room) || STATE_RANK[a.state] - STATE_RANK[b.state] || a.room.localeCompare(b.room));
}
// What to do with the time there is: the most urgent overdue or due-soon jobs that fit, three at
// most. Jobs not due yet aren't offered, so nobody is nudged to do one early.
function choreSuggest(jobs, minutes, day = today()) {
 const out = []; let left = minutes;
 for (const r of jobs.filter(x => effortMin(x) <= minutes && choreState(x, day) !== 'ok').sort((a, b) => (a.next || '9').localeCompare(b.next || '9'))) {
  if (out.length === 3) break; if (effortMin(r) <= left) { out.push(r); left -= effortMin(r); }
 }
 return out;
}
const unassigned = r => !takesTurns(r) && !(Array.isArray(r.who) && r.who.some(id => person(id)));

/* ================= shared points (opt in) ================= */
// One award per completed occurrence, as an item whose id comes from the occurrence: two devices
// or a retry write the same document, and undo deletes just that one. Weeks start on Monday, read
// in the household's (the server's) time zone when this device knows it. A week that has ended
// keeps its awards: undoing something from it takes nothing away.
const pointsOn = () => !!(HOME.points && HOME.points.on);
// The server's zone, asked for once at start (the same answer prepared.js reads) and kept for next time.
// Kept per household, so switching households never uses another one's zone.
const zoneKey = () => 'vesta.zone.' + ((VESTA.household && VESTA.household.id) || 'local');
let HOME_ZONE = '';
try { HOME_ZONE = localStorage.getItem(zoneKey()) || ''; } catch (e) {}
function loadZone() {
 const h = VESTA.household; if (!h || !h.id || typeof fetch !== 'function') return;
 fetch('/api/h/' + h.id + '/notices', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => {
  if (!j || typeof j.zone !== 'string') return; HOME_ZONE = j.zone;
  try { localStorage.setItem(zoneKey(), j.zone); } catch (e) {}
 }, () => {});
}
const homeZone = () => { const n = window.VESTA_NOTICES, s = n && n.state && n.state.status; return s && typeof s.zone === 'string' && s.zone ? s.zone : HOME_ZONE; };
function homeDay(ms = Date.now()) {
 const z = homeZone(); if (!z) return ymd(new Date(ms));
 try { const p = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: z, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms))) p[x.type] = x.value; return `${p.year}-${p.month}-${p.day}`; } catch (e) { return ymd(new Date(ms)); }
}
const thisWeek = () => startOfWeek(homeDay());
const awardKey = (kind, id, occ) => [kind, id, occ].join('_');
const awardId = key => ('aw_' + key).replace(/[^\w\-.~:@+]/g, '_').slice(0, 200);
const awardPts = a => Math.max(1, Math.min(3, Math.round(+a.pts) || 1));
const awardsIn = week => of('award').filter(a => a.week === week).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
const weekPoints = week => awardsIn(week).reduce((s, a) => s + awardPts(a), 0);
// The target set for a week, else the last one set before it.
function targetFor(week) {
 const ts = (HOME.points && HOME.points.targets) || {}, k = Object.keys(ts).filter(x => x <= week && +ts[x] > 0).sort().pop();
 return k ? +ts[k] : 10;
}
function credit(kind, r, occ, pts = 1) {
 if (!pointsOn() || !r) return null;
 const key = awardKey(kind, r.id, occ || ''), id = awardId(key); if (R.has(id)) return null;
 const day = homeDay();
 return put({ id, type: 'award', key, kind, item: r.id, title: String(r.title || '').slice(0, 120), pts, day, week: startOfWeek(day), createdAt: Date.now() }, false);
}
function uncredit(kind, r, occ) {
 if (!r) return; const a = R.get(awardId(awardKey(kind, r.id, occ || '')));
 if (a && a.week === thisWeek()) del(a.id, true);
}
// What the toast adds after a completion that earned points.
function pointsNote(a) {
 if (!a) return '';
 const n = weekPoints(a.week), tg = targetFor(a.week), p = awardPts(a);
 return ` · +${p} ${p === 1 ? 'point' : 'points'}, ${n} of ${tg} this week` + (n >= tg && n - p < tg ? '. You reached the target together' : '');
}

function billNext(due, rep, repeatDay) {
 switch (rep) {
  case 'weekly': return addDays(due, 7);
  case 'biweekly': return addDays(due, 14);
  case 'monthly': return addMonths(due, 1);
  case 'quarterly': return addMonths(due, 3);
  case 'semiannual': return addMonths(due, 6, repeatDay);
  case 'yearly': return addMonths(due, 12);
  default: return '';
 }
}

/* ================= ui state ================= */
const VIEWS = ['today', 'calendar', 'tasks', 'lists', 'house', 'money', 'projects', 'goals', 'meals', 'trips', 'pages', 'reset', 'activity', 'family', 'more', 'search'];
const U = { view: 'today', who: 'all', calDay: null, calMode: 'month', listId: null, gview: 'areas', sort: ['due', 1], detail: null, sheet: null, mealTab: 'week', tq: null, resetStep: 0, actWho: 'all', houseTab: 'jobs', choreMin: 10, choreQuick: false };
try { const s = JSON.parse(localStorage.getItem('vesta.ui') || 'null'); if (s) for (const k of ['who', 'calMode', 'listId', 'shoppingId', 'gview', 'sort', 'pfolder', 'pview']) if (s[k] != null) U[k] = s[k]; } catch (e) {}
const saveUi = () => { try { localStorage.setItem('vesta.ui', JSON.stringify({ who: U.who, calMode: U.calMode, listId: U.listId, shoppingId: U.shoppingId, gview: U.gview, sort: U.sort, pfolder: U.pfolder, pview: U.pview })); } catch (e) {} };

/* ================= theme (per device) ================= */
let THEME = 'auto';
try { THEME = localStorage.getItem('vesta.theme') || 'auto'; } catch (e) {}
function setTheme(t) {
 THEME = t; const r = document.documentElement;
 if (t === 'light' || t === 'dark') r.setAttribute('data-vesta-theme', t); else r.removeAttribute('data-vesta-theme');
 try { localStorage.setItem('vesta.theme', t); } catch (e) {}
}
const THEME_ICON = { light: 'today', dark: 'M15 3a9 9 0 1 0 6 12a7 7 0 1 1-6-12z', auto: 'M12 3a9 9 0 1 1 0 18z M12 3a9 9 0 1 0 0 18' };
const THEME_LABEL = { auto: 'Auto', light: 'Light', dark: 'Dark' };
const themeBtn = () => `<button type="button" class="thbtn" data-act="theme-cycle" aria-label="Theme: ${THEME_LABEL[THEME]}. Switch theme">${icon(THEME_ICON[THEME])}${THEME_LABEL[THEME]}</button>`;
/* ================= a page from an older release ================= */
// A Home Screen app can keep its page for days, or start from an old copy of it, while this
// code loads fresh: a new release then runs inside the last one's page and styles. The release
// is stamped into index.html when the image is built (Dockerfile). The app asks the server for
// its page; if it has a newer release, a small message offers to reload. Going to the
// background still reloads once it has saved, and only if nothing would be lost.
const pageBuild = () => { const m = document.querySelector?.('meta[name="vesta-build"]'); return m ? m.getAttribute('content') : null; };
function serverBuild(html) { return (/<meta name="vesta-build" content="([^"]*)">/.exec(html) || [])[1] || ''; }
// tried: releases this device already reloaded for, so two servers in turn can't bounce it.
function reloadFor(page, server, tried) { return !!server && server !== page && !tried.includes(server); }
function held(s) { return !!(s.sheet || s.typing || s.unsaved || s.writes > 0); }
function busy(s) { return held(s) || !!s.toast; }
const TRIED = 'vesta.reloadedFor', stores = [() => sessionStorage, () => localStorage];
const FIELDS = ['#app input:not([type])', ...['text', 'search', 'email', 'url', 'tel', 'number'].map(t => `#app input[type=${t}]`), '#app textarea'].join(',');
// The reloaded page's address says which release it came for (?r=), for when storage can't.
// Read it once, then take it out of the address.
let triedHere = '';
try {
 const u = new URL(location.href); triedHere = u.searchParams.get('r') || '';
 if (triedHere) { u.searchParams.delete('r'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); }
} catch (e) {}
function triedBuilds() {
 const out = new Set();
 for (const st of stores) { try { (st().getItem(TRIED) || '').split(' ').forEach(v => v && out.add(v)); } catch (e) {} }
 if (triedHere) out.add(triedHere);
 return [...out];
}
function pageState() {
 const q = sel => document.querySelector(sel), all = sel => [...document.querySelectorAll(sel)], ae = document.activeElement;
 return {
  sheet: !!q('#sheet.on,#picker.on'), toast: !!q('#toast.show'),
  typing: !!(ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable)),
  // an editor waiting to save, or text typed into a field and not saved yet, focused or not
  unsaved: all('.ed').some(ed => ed._t) || all(FIELDS).some(i => i.value !== i.defaultValue),
  writes: writing,
 };
}
let newBuild = '', buildAt = 0;
function showUpdate() {
 const el = $('update'); if (!el) return;
 if (newBuild) el.classList.add('show'); else el.classList.remove('show');
}
function checkBuild() {
 if (typeof fetch !== 'function' || !document.querySelector || document.hidden || Date.now() - buildAt < 60e3) return;
 buildAt = Date.now();
 return fetch('/', { cache: 'no-store' }).then(r => (r.ok ? r.text() : '')).then(html => {
  const now = serverBuild(html);
  newBuild = reloadFor(pageBuild(), now, triedBuilds()) ? now : '';
  showUpdate();
 }).catch(() => {});
}
function takeBuild() {
 const v = newBuild, list = [...triedBuilds().filter(x => x !== v), v].slice(-5).join(' ');
 for (const st of stores) { try { st().setItem(TRIED, list); } catch (e) {} }
 const u = new URL(location.href); u.searchParams.set('r', v);
 location.replace(u.pathname + u.search + u.hash);
}
function reloadNow() {
 if (!newBuild || !document.hidden || busy(pageState())) return false;
 takeBuild();
 return true;
}
function applyUpdate() {
 if (!newBuild) return false;
 if (typeof edFlush === 'function') document.querySelectorAll('.ed').forEach(edFlush);
 const s = pageState();
 if (held(s)) {
  if (s.writes > 0) setTimeout(applyUpdate, 1500);
  else toast('Finish what you’re doing, then tap Reload.');
  return false;
 }
 takeBuild();
 return true;
}
function leaving() {
 if (!newBuild) return;
 if (typeof edFlush === 'function') document.querySelectorAll('.ed').forEach(edFlush);
 // A save just started waits a moment; if it's still going, the next time in the background.
 if (writing) setTimeout(reloadNow, 1500); else reloadNow();
}
document.addEventListener('visibilitychange', () => (document.hidden ? leaving() : (showUpdate(), checkBuild())));
setTimeout(checkBuild, 2000);
setInterval(() => { if (!document.hidden) checkBuild(); }, 15e3);
if ($('update-reload')) $('update-reload').onclick = applyUpdate;
/* ================= toast ================= */
let tT, undoFn = null;
function toast(msg, undo) { $('toast-text').textContent = msg; undoFn = undo || null; $('toast-undo').style.display = undo ? '' : 'none'; $('toast').classList.add('show'); clearTimeout(tT); tT = setTimeout(() => $('toast').classList.remove('show'), 5000); }
