'use strict';
// The phone layout: one Add, a light header mark, a picture with no box, iPhone sizes, and a page
// from an older release offering a reload, and reloading itself in the background.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const load = require('./load');

const file = f => fs.readFileSync(path.join(__dirname, '..', f));
const css = file('app/app.css').toString();

function app() {
 const a = load(['core.js', 'editor.js', 'views1.js', 'sheets.js', 'actions.js'],
  ['viewToday', 'renderShell', 'reloadFor', 'serverBuild'], 'function render() {}');
 a.els.dock = { innerHTML: '' };
 a.els.side = { innerHTML: '' };
 a.setHome({ name: 'Our home', people: [{ id: 'ana', name: 'Ana', c: 1 }, { id: 'sam', name: 'Sam', c: 2 }] });
 a.setMe('ana');
 return a;
}

test('the phone header has one Add, and Today adds nothing that floats over it', () => {
 const a = app();
 a.U.view = 'today';
 const top = a.renderShell();
 assert.equal(top.match(/data-act="quick-add"/g).length, 1);
 const today = a.viewToday();
 assert.doesNotMatch(today, /quick-add|class="fab/);
 assert.doesNotMatch(file('app/index.html').toString(), /fab/);
 // only the tab bar, the sheets, the toast and the header are fixed: no button floats over the page
 const fixed = [...css.matchAll(/([^{}]+)\{[^}]*position:fixed/g)].map(m => m[1].trim());
 assert.deepEqual(fixed, ['.top', 'nav.dock', '#sheet,#picker', '#toast,#update']);
});

test('the header mark has no dark square, so it reads in light and dark', () => {
 const top = app().renderShell();
 assert.match(top, /class="ws"[^>]*><svg class="mark"/);
 assert.doesNotMatch(top, /icon-180/);
 assert.match(css, /\.ws \.mark\{[^}]*background:var\(--orb\)/);
});

test('Today uses the bento hero, and pictures still stay inside their box', () => {
 const today = app().viewToday();
 assert.match(today, /class="bento"/);
 assert.match(today, /hero-card/);
 assert.match(today, /Events today/);
 assert.doesNotMatch(css, /mix-blend-mode/);
 assert.match(css, /img\{max-width:100%\}/);
 assert.match(css, /grid-template-columns:repeat\(12/);
});

test('the phone header stays clear of the status bar, and the feed clears the floating dock', () => {
 assert.match(css, /\.top\{[^}]*position:fixed/);
 assert.match(css, /--bar:calc\(72px \+ env\(safe-area-inset-top\)\)/);
 assert.match(css, /@media\(max-width:768px\)\{[^@]*--bar:calc\(64px \+ env\(safe-area-inset-top\)\)/);
 assert.match(css, /main\{padding:calc\(var\(--bar\) \+ 12px\)/);
 assert.match(css, /nav\.dock\{[^}]*height:58px/);
 assert.match(css, /backdrop-filter:blur\(16px\)/);
 assert.match(css, /body\.signin \.dock,body\.signin \.top,body\.signin \.side\{display:none!important\}/);
});

test('phone tap targets stay large, and fields do not zoom', () => {
 assert.match(css, /--dock:calc\(70px \+ max\(env\(safe-area-inset-bottom\), 10px\)\)/);
 assert.match(css, /nav\.dock button\{[^}]*min-height:44px/);
 assert.match(css, /@media\(max-width:600px\)\{\n body\{font-size:16px/);
 for (const m of css.matchAll(/([^{}]*(?:input|select|textarea)[^{}]*)\{([^}]*)\}/g)) {
  const size = /font-size:(\d+)px/.exec(m[2]);
  if (size && +size[1] < 16) assert.match(css, new RegExp(`@media\\(pointer:coarse\\)\\{[^@]*${m[1].trim().split(',').pop().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^{]*\\{font-size:16px`), m[1]);
 }
});

test('the phone dock has five tabs, and desktop keeps the wider pill', () => {
 const a = app();
 a.els.dock = { innerHTML: '' };
 a.els.side = { innerHTML: '' };
 a.U.view = 'today';
 const top = a.renderShell();
 const dock = [...a.els.dock.innerHTML.matchAll(/data-v="([^"]+)"[^>]*>[\s\S]*?<\/span>([^<]+)/g)].map(m => [m[1], m[2]]);
 assert.deepEqual(dock, [['today', 'Today'], ['calendar', 'Calendar'], ['tasks', 'Tasks'], ['lists', 'Lists'], ['more', 'More']]);
 assert.match(top, /class="nav-pill"/);
 for (const label of ['Today', 'Calendar', 'Chores', 'Lists', 'Atlas', 'Notes', 'More']) assert.match(top, new RegExp('>' + label + '<'));
 assert.match(css, /nav\.dock button\[aria-current=page\]\{[^}]*background:var\(--ink\)/);
});

// A page in the background with a newer release waiting: what reloadNow and leaving see.
function leavingApp({ state = {}, writes = 0, search = '', storage = 'works' } = {}) {
 // The address the page opened at, and what it changes it to.
 const start = `function render() {}
globalThis.location = { href: 'https://vesta.example/${search}#today', search: '${search}', hash: '#today' };
globalThis.history = { state: null, replaceState: (s, t, u) => { globalThis.addressNow = u; } };`;
 const a = load(['core.js', 'editor.js', 'views1.js', 'sheets.js', 'actions.js'],
  ['reloadFor', 'busy', 'serverBuild', 'reloadNow', 'leaving', 'pageState', 'triedBuilds',
   '__set: (k, v) => { globalThis[k] = v; }', '__get: k => globalThis[k]', 'setWriting: n => { writing = n; }', 'setNew: v => { newBuild = v; }'],
  start);
 const went = [], timers = [], kept = new Map();
 const st = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
 const broken = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } };
 const ed = { id: 'notes', _t: state.editing ? 1 : null };
 a.__set('sessionStorage', storage === 'works' ? st : broken); a.__set('localStorage', storage === 'works' ? st : broken);
 a.__set('location', { href: 'https://vesta.example/#today', search: '', hash: '#today', replace: u => went.push(u) });
 a.__set('setTimeout', f => { timers.push(f); return 0; });
 a.__set('document', {
  hidden: true, activeElement: state.typing ? { tagName: 'INPUT' } : { tagName: 'BODY' },
  querySelector: sel => (state.sheet && sel.includes('#sheet.on')) || (state.toast && sel === '#toast.show') ? {} : null,
  querySelectorAll: sel => sel === '.ed' ? [ed] : sel.includes('#app input[type=text]') ? (state.fields || []) : [],
  addEventListener() {},
 });
 a.setWriting(writes); a.setNew('2.8.0');
 return Object.assign(a, { went, timers, kept, ed });
}

test('a newer release is reloaded for once, and two servers in turn can\'t bounce the page', () => {
 const a = app();
 assert.equal(a.serverBuild('<meta name="vesta-build" content="2.8.0">'), '2.8.0');
 assert.equal(a.serverBuild('<title>Vesta</title>'), '');
 assert.equal(a.reloadFor('2.7.0', '2.8.0', []), true);
 assert.equal(a.reloadFor(null, '2.8.0', []), true); // a page from before the stamp
 assert.equal(a.reloadFor('2.8.0', '2.8.0', []), false);
 assert.equal(a.reloadFor('', '', []), false); // not a release build
 assert.equal(a.reloadFor('2.7.0', '2.8.0', ['2.8.0']), false); // tried already
 assert.equal(a.reloadFor('2.8.0', '2.7.0', ['2.7.0', '2.8.0']), false); // back to one tried before
});

test('in the background, with nothing to lose, the page reloads and remembers the release', () => {
 const a = leavingApp();
 assert.equal(a.reloadNow(), true);
 assert.deepEqual(a.went, ['/?r=2.8.0#today']);
 assert.equal(a.kept.get('vesta.reloadedFor'), '2.8.0');
});

for (const [name, state] of [['a sheet is open', { sheet: true }], ['the undo toast shows', { toast: true }],
 ['a field has the focus', { typing: true }], ['quick add has text in it', { fields: [{ value: 'Dentist Tue', defaultValue: '' }] }],
 ['New task has text, left by tapping elsewhere', { fields: [{ value: '', defaultValue: '' }, { value: 'Call the plu', defaultValue: '' }] }],
 ['a note\'s title was changed and not saved', { fields: [{ value: 'Garden plans 2027', defaultValue: 'Garden plans' }] }]]) {
 test(`no reload while ${name}: it waits for the next time in the background`, () => {
  const a = leavingApp({ state });
  assert.equal(a.busy(a.pageState()), true);
  a.leaving();
  a.timers.forEach(f => f());
  assert.deepEqual(a.went, []);
 });
}

test('no reload while a save is still going', () => {
 const a = leavingApp({ writes: 1 });
 a.leaving();
 assert.equal(a.timers.length, 1); // looks again in a moment
 a.timers[0]();
 assert.deepEqual(a.went, []);
 a.setWriting(0);
 a.timers[0]();
 assert.deepEqual(a.went, ['/?r=2.8.0#today']);
});

test('an editor\'s pending save is made before leaving, and the reload waits for it', () => {
 const a = leavingApp({ state: { editing: true } });
 const saved = [];
 a.__set('edFlush', ed => { saved.push(ed.id); ed._t = null; a.setWriting(1); });
 a.leaving();
 assert.deepEqual(saved, ['notes']);
 a.timers.forEach(f => f());
 assert.deepEqual(a.went, []);
});

test('fields as they were drawn don\'t hold the reload back', () => {
 const a = leavingApp({ state: { fields: [{ value: '', defaultValue: '' }, { value: 'Garden plans', defaultValue: 'Garden plans' }] } });
 assert.equal(a.busy(a.pageState()), false);
 a.leaving();
 assert.deepEqual(a.went, ['/?r=2.8.0#today']);
});

test('a page in front never reloads', () => {
 const a = leavingApp();
 a.__set('document', { hidden: false, querySelector: () => null, querySelectorAll: () => [], activeElement: null });
 assert.equal(a.reloadNow(), false);
});

test('when storage fails, the address remembers the release, so the page can\'t reload again and again', () => {
 const a = leavingApp({ storage: 'broken' });
 assert.equal(a.reloadNow(), true);
 const again = leavingApp({ storage: 'broken', search: '?r=2.8.0' });
 assert.equal(again.triedBuilds().join(' '), '2.8.0');
 assert.equal(again.__get('addressNow'), '/#today'); // ?r= is read, then taken out of the address
 assert.equal(again.reloadFor('2.7.0', '2.8.0', again.triedBuilds()), false);
});

function openApp({ page = '2.7.0', server = '2.8.0', state = {}, writes = 0 } = {}) {
 const start = `function render() {}
globalThis.location = { href: 'https://vesta.example/#today', search: '', hash: '#today' };
globalThis.history = { state: null, replaceState() {} };`;
 const a = load(['core.js', 'editor.js', 'views1.js', 'sheets.js', 'actions.js'],
  ['reloadFor', 'busy', 'serverBuild', 'reloadNow', 'leaving', 'pageState', 'checkBuild', 'applyUpdate',
   '__set: (k, v) => { globalThis[k] = v; }', '__get: k => globalThis[k]', 'setWriting: n => { writing = n; }'],
  start);
 const went = [], shown = { on: false }, timers = [];
 const update = { classList: { add: c => { if (c === 'show') shown.on = true; }, remove: c => { if (c === 'show') shown.on = false; }, contains: c => c === 'show' && shown.on } };
 const toastEl = { classList: { add() {}, remove() {}, contains: () => false }, style: {} };
 a.els.update = update;
 a.els['update-reload'] = { onclick: null };
 a.els.toast = toastEl;
 a.els['toast-text'] = { textContent: '' };
 a.els['toast-undo'] = { style: {} };
 const kept = new Map();
 a.__set('sessionStorage', { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) });
 a.__set('localStorage', { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) });
 a.__set('location', { href: 'https://vesta.example/#today', search: '', hash: '#today', replace: u => went.push(u) });
 a.__set('setTimeout', f => { timers.push(f); return 0; });
 a.__set('fetch', async () => ({ ok: true, text: async () => `<meta name="vesta-build" content="${server}">` }));
 const ed = { id: 'notes', _t: state.editing ? 1 : null };
 a.__set('document', {
  hidden: false, activeElement: state.typing ? { tagName: 'INPUT' } : { tagName: 'BODY' },
  getElementById: id => a.els[id] || { style: {}, classList: { add() {}, remove() {}, contains: () => false } },
  querySelector: sel => {
   if (sel === 'meta[name="vesta-build"]') return { getAttribute: () => page };
   if ((state.sheet && sel.includes('#sheet.on')) || (state.toast && sel === '#toast.show')) return {};
   return null;
  },
  querySelectorAll: sel => sel === '.ed' ? [ed] : (sel.includes('#app input') || sel.includes('#app textarea')) ? (state.fields || []) : [],
  addEventListener() {},
 });
 a.setWriting(writes);
 return Object.assign(a, { went, timers, shown, kept });
}

test('a newer release shows a small message offering to reload', async () => {
 const a = openApp();
 await a.checkBuild();
 assert.equal(a.shown.on, true);
 assert.match(file('app/index.html').toString(), /id="update"[^>]*>[\s\S]*A new version is ready\.[\s\S]*id="update-reload"/);
 assert.match(css, /#update\.show\{display:flex\}/);
});

test('the same release shows no reload message', async () => {
 const a = openApp({ server: '2.7.0' });
 await a.checkBuild();
 assert.equal(a.shown.on, false);
});

test('Reload on the message loads the new version', async () => {
 const a = openApp();
 await a.checkBuild();
 assert.equal(a.applyUpdate(), true);
 assert.deepEqual(a.went, ['/?r=2.8.0#today']);
 assert.equal(a.kept.get('vesta.reloadedFor'), '2.8.0');
});

test('the reload message stays, and nothing reloads, while someone is typing', async () => {
 const a = openApp({ state: { typing: true } });
 await a.checkBuild();
 assert.equal(a.shown.on, true);
 assert.equal(a.applyUpdate(), false);
 a.leaving();
 a.timers.forEach(f => f());
 assert.deepEqual(a.went, []);
 assert.equal(a.els['toast-text'].textContent, 'Finish what you’re doing, then tap Reload.');
});

test('the reload message stays, and nothing reloads, while a note or field is being edited', async () => {
 const a = openApp({ state: { fields: [{ value: 'Garden plans 2027', defaultValue: 'Garden plans' }] } });
 await a.checkBuild();
 assert.equal(a.shown.on, true);
 assert.equal(a.applyUpdate(), false);
 const doc = a.__get('document');
 doc.hidden = true;
 a.leaving();
 assert.deepEqual(a.went, []);
});

test('a page in front with a newer release waits for Reload, and does not reload by itself', async () => {
 const a = openApp();
 await a.checkBuild();
 assert.equal(a.reloadNow(), false);
 assert.deepEqual(a.went, []);
 assert.equal(a.shown.on, true);
});

test('the image build stamps the release into the page and its stylesheet', () => {
 const page = file('app/index.html').toString(), docker = file('../Dockerfile').toString();
 assert.ok(page.includes('<meta name="vesta-build" content="">'));
 assert.ok(page.includes('<link rel="stylesheet" href="app.css">'));
 assert.ok(docker.includes('name=\\"vesta-build\\" content=\\"\\"'));
 assert.ok(docker.includes('s/href=\\"app.css\\"/href=\\"app.css?v=$VERSION\\"/'));
 // notes.css too (notes.js), so old notes styles can't outlive an update.
 assert.ok(page.includes('<link rel="stylesheet" href="notes.css">'));
 assert.ok(docker.includes('s/href=\\"notes.css\\"/href=\\"notes.css?v=$VERSION\\"/'));
 assert.ok(docker.includes('grep -q "notes.css?v=$VERSION"'));
});
