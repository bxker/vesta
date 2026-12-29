'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load');
// Arrays made inside the app's context aren't this one's, so compare them as JSON.
const same = (x, y, m) => assert.deepEqual(JSON.parse(JSON.stringify(x)), y, m);

function app() {
 const a = load(['core.js', 'editor.js', 'views1.js', 'views2.js', 'notes.js', 'search.js', 'sheets.js', 'actions.js'],
  ['viewPages', 'act', 'folders', 'folderOf', 'folderPath', 'parentOf', 'canNest', 'nestFolder', 'moveNote', 'deleteFolder',
   'migrateFolders', 'notesIn', 'sortNotes', 'notesAt', 'NOTES_FORM', 'NOTES_UI', 'HOME_', 'pages', 'icon', 'mdInline', 'backlinks', 'plainText', 'setDB: d => { DB = d; }'],
  'function viewSearch() { return ""; } window.scrollTo = () => {}; const HOME_ = () => HOME;');
 a.setHome({ name: 'Our home', people: [{ id: 'ana', name: 'Ana', c: 1 }] });
 a.setMe('ana');
 a.setLoaded();
 a.add = (type, id, title, fields) => a.R.set(id, { type, id, title, ...fields });
 a.folder = (id, title, parent = '') => a.add('folder', id, title, { parent });
 a.note = (id, title, fields) => a.add('page', id, title, { body: '', ...fields });
 a.click = (action, id, q) => a.act(action, { dataset: { id, q } });
 return a;
}

test('Folders kept in the household settings become folder items once, with the same ids', async () => {
 const a = app();
 a.setHome({ ...a.HOME_(), folders: [{ id: 'fd_house', name: 'House' }, { id: 'fd_kids', name: 'Kids' }] });
 a.note('n1', 'Paint colours', { folder: 'fd_house' });
 // Until they move, they still count, so nothing looks lost.
 same(a.folders().map(f => f.title), ['House', 'Kids']);
 assert.equal(a.folderOf(a.R.get('n1')), 'fd_house');
 assert.equal(await a.migrateFolders(), true);
 assert.equal(a.R.get('fd_house').type, 'folder');
 assert.equal(a.R.get('fd_house').title, 'House');
 assert.equal(a.R.get('fd_house').parent, '');
 assert.equal(a.HOME_().folders, undefined);
 assert.equal(a.folderOf(a.R.get('n1')), 'fd_house');
 assert.equal(await a.migrateFolders(), false);
 assert.equal(a.folders().length, 2);
});

test('If a folder item doesn’t save, the copy in the settings stays, and the next try finishes', async () => {
 const a = app(), failing = new Set(['items/fd_kids']), wrote = [];
 a.setDB({ doc: path => ({ set: data => { wrote.push(path); return failing.has(path) ? Promise.reject({ code: 'unavailable' }) : Promise.resolve(); } }) });
 a.setHome({ ...a.HOME_(), folders: [{ id: 'fd_house', name: 'House' }, { id: 'fd_kids', name: 'Kids' }] });
 a.note('n1', 'Spelling list', { folder: 'fd_kids' });
 assert.equal(await a.migrateFolders(), false);
 assert.equal(a.HOME_().folders.length, 2, 'the settings keep both');
 assert.ok(!wrote.includes('home/settings'));
 assert.equal(a.folderOf(a.R.get('n1')), 'fd_kids', 'the note stays in its folder');
 // The next run saves both again, even the one the device already has, then lets the copy go.
 failing.clear(); wrote.length = 0;
 assert.equal(await a.migrateFolders(), true);
 assert.ok(wrote.includes('items/fd_house') && wrote.includes('items/fd_kids'));
 await new Promise(r => setImmediate(r));
 assert.ok(wrote.includes('home/settings'));
 assert.equal(a.HOME_().folders, undefined);
 assert.equal(a.folderOf(a.R.get('n1')), 'fd_kids');
});

test('Folders nest three deep, never inside themselves', () => {
 const a = app();
 a.folder('h', 'Household'); a.folder('ap', 'Appliances', 'h'); a.folder('m', 'Manuals', 'ap'); a.folder('k', 'Kids');
 same(a.folderPath('m').map(f => f.title), ['Household', 'Appliances', 'Manuals']);
 assert.equal(a.canNest('k', 'ap'), true);
 assert.equal(a.canNest('k', 'm'), false, 'a fourth level');
 assert.equal(a.canNest('h', 'm'), false, 'inside its own subfolder');
 assert.equal(a.canNest('ap', 'k'), true, 'Appliances and Manuals fit under Kids');
 assert.equal(a.nestFolder('h', 'ap'), false);
 assert.equal(a.R.get('h').parent, '');
 assert.equal(a.nestFolder('ap', 'k'), true);
 same(a.folderPath('m').map(f => f.title), ['Kids', 'Appliances', 'Manuals']);
 // A parent that was deleted, or a loop written by two devices at once, counts as the top.
 a.folder('lost', 'Lost', 'gone');
 a.folder('x', 'X', 'y'); a.folder('y', 'Y', 'x');
 assert.equal(a.parentOf(a.R.get('lost')), '');
 assert.equal(a.parentOf(a.R.get('x')), '');
 assert.equal(a.parentOf(a.R.get('y')), '');
});

test('Two devices nesting at once can’t make a fourth level: that folder shows at the top', () => {
 const a = app();
 a.folder('a1', 'A'); a.folder('b1', 'B', 'a1'); a.folder('c1', 'C', 'b1');
 a.folder('d1', 'D'); a.folder('e1', 'E', 'd1');
 // One device put D inside C while the other kept C three deep: D would be a fourth level.
 a.R.set('d1', { ...a.R.get('d1'), parent: 'c1' });
 assert.equal(a.parentOf(a.R.get('d1')), '');
 assert.equal(a.parentOf(a.R.get('e1')), 'd1');
 same(a.folderPath('e1').map(f => f.title), ['D', 'E']);
 assert.equal(Math.max(...a.folders().map(f => a.folderPath(f.id).length)), 3);
});

test('Dropping a note or a folder on a folder moves it', () => {
 const a = app();
 a.folder('h', 'Household'); a.folder('k', 'Kids'); a.note('n1', 'Dishwasher', {});
 const drop = (id, to) => a.fire('drop', { preventDefault() {}, target: { closest: sel => sel === '[data-ndrop]' ? { dataset: { ndrop: to }, classList: { remove() {} } } : null }, dataTransfer: { getData: t => t === 'application/x-vesta-note' ? id : '' } });
 drop('n1', 'h');
 assert.equal(a.R.get('n1').folder, 'h');
 drop('n1', 'none');
 assert.equal(a.R.get('n1').folder, '');
 drop('k', 'h');
 assert.equal(a.R.get('k').parent, 'h');
 drop('h', 'k');
 assert.equal(a.R.get('h').parent, '', 'not inside its own subfolder');
 drop('n1', 'attached');
 assert.equal(a.R.get('n1').folder, '');
});

test('Deleting a folder moves what was in it up one level, and undo puts it back', () => {
 const a = app();
 a.folder('h', 'Household'); a.folder('ap', 'Appliances', 'h'); a.folder('m', 'Manuals', 'ap');
 a.note('n1', 'Dishwasher', { folder: 'ap' }); a.note('n2', 'Oven manual', { folder: 'm' });
 a.deleteFolder('ap');
 assert.equal(a.R.has('ap'), false);
 assert.equal(a.R.get('n1').folder, 'h');
 assert.equal(a.R.get('m').parent, 'h');
 assert.equal(a.R.get('n2').folder, 'm');
 a.undo();
 assert.equal(a.R.get('ap').parent, 'h');
 assert.equal(a.R.get('n1').folder, 'ap');
 assert.equal(a.R.get('m').parent, 'ap');
});

test('A folder counts its subfolders’ notes; All notes leaves out notes on tasks and events', () => {
 const a = app();
 a.folder('h', 'Household'); a.folder('ap', 'Appliances', 'h');
 a.note('n1', 'Dishwasher', { folder: 'ap', body: 'Filter #warranty' }); a.note('n2', 'Loose', {});
 a.add('task', 't1', 'Call plumber', { notes: 'Ask about the #warranty' });
 assert.equal(a.notesIn('h').length, 0);
 assert.equal(a.notesIn('h', { deep: true }).length, 1);
 same(a.notesIn('all').map(p => p.id).sort(), ['n1', 'n2']);
 same(a.notesIn('none').map(p => p.id), ['n2']);
 same(a.notesIn('attached').map(p => p.id), ['t1']);
 same(a.notesIn('all', { tag: 'warranty' }).map(p => p.id).sort(), ['n1', 't1']);
});

test('Pinned notes come first, then by the chosen order', () => {
 const a = app();
 a.note('b', 'Banana', { updatedAt: 3, createdAt: 1 }); a.note('a', 'Apple', { updatedAt: 1, createdAt: 3 }); a.note('p', 'Zebra', { pinned: true, updatedAt: 0, createdAt: 0 });
 const ids = sort => a.sortNotes(a.pages(), sort).map(p => p.id);
 same(ids('edited'), ['p', 'b', 'a']);
 same(ids('created'), ['p', 'a', 'b']);
 same(ids('title'), ['p', 'a', 'b']);
});

test('The address says where you are: Notes, a folder, or a note', () => {
 const a = app();
 a.folder('h', 'Household'); a.folder('ap', 'Appliances', 'h');
 a.note('n1', 'Dishwasher', { folder: 'ap', body: 'Bosch 500' }); a.note('n2', 'Gift ideas', {});
 a.U.view = 'pages'; a.U.detail = null;
 let html = a.viewPages();
 assert.match(html, /data-at="home"/);
 assert.match(html, /<h1 id="screen-title"[^>]*>Notes<\/h1>/);
 assert.match(html, /data-act="nplace" data-id="h"/);
 assert.doesNotMatch(html, /data-act="nplace" data-id="ap"/, 'Appliances waits until Household is opened');
 a.click('nfold', 'h');
 assert.match(a.viewPages(), /data-act="nplace" data-id="ap"/);
 a.U.detail = 'ap';
 html = a.viewPages();
 assert.match(html, /data-at="list"/);
 assert.match(html, />Appliances<\/h1>/);
 assert.match(html, /‹ Household/);
 assert.match(html, /Household \/ Appliances/);
 assert.match(html, /Dishwasher/);
 assert.doesNotMatch(html, /data-act="open-rec" data-id="n2"/);
 a.U.detail = 'n1';
 html = a.viewPages();
 assert.match(html, /data-at="note"/);
 assert.match(html, /id="ed-page-n1"/);
 assert.match(html, /‹ Appliances/);
 assert.match(html, /data-act="note-move" data-id="n1"/);
 a.U.detail = 'gone';
 assert.match(a.viewPages(), /This note was deleted/);
});

test('Moving a note, making a folder inside a folder, and undo', () => {
 const a = app();
 a.folder('h', 'Household'); a.note('n1', 'Dishwasher', {});
 assert.equal(a.moveNote('n1', 'h'), true);
 assert.equal(a.R.get('n1').folder, 'h');
 a.undo();
 assert.equal(a.R.get('n1').folder, '');
 const form = (id, name, parent) => ({ dataset: { id }, name: { value: name }, parent: { value: parent } });
 const v = f => n => String(f[n].value).trim();
 let f = form('', 'Appliances', 'h'); a.NOTES_FORM.folder(f, v(f));
 const ap = a.folders().find(x => x.title === 'Appliances');
 assert.equal(ap.parent, 'h');
 f = form('', 'Manuals', ap.id); a.NOTES_FORM.folder(f, v(f));
 f = form('', 'Too deep', a.folders().find(x => x.title === 'Manuals').id); a.NOTES_FORM.folder(f, v(f));
 assert.equal(a.folders().find(x => x.title === 'Too deep').parent, '', 'a fourth level goes to the top instead');
 f = form(ap.id, 'Kitchen appliances', 'h'); a.NOTES_FORM.folder(f, v(f));
 assert.equal(a.R.get(ap.id).title, 'Kitchen appliances');
});

test('A note’s saved icon can’t put markup into the page, wherever icons are drawn', () => {
 const a = app(), probe = 'x"/><img src=x onerror="alert(1)"><path d="';
 assert.doesNotMatch(a.icon(probe), /<img|onerror/);
 assert.match(a.icon('folder'), /<path d="M3 7/);
 assert.match(a.icon('M5 12.5l4.5 4.5L19 7'), /d="M5 12.5l4.5 4.5L19 7"/, 'paths written in code still work');
 assert.equal(a.icon('constructor'), a.icon('page'));
 a.note('bad', 'Evil', { icon: probe, pinned: true, body: 'hi' });
 a.U.view = 'pages'; a.U.pview = 'grid'; a.U.detail = 'all';
 assert.doesNotMatch(a.viewPages(), /<img|onerror/);
 a.U.pview = 'list'; a.U.detail = null;
 assert.doesNotMatch(a.viewPages(), /<img|onerror/);
});

test('[[ ]] links go by id: they show the name today, survive a rename, and count as backlinks', () => {
 const a = app();
 a.note('reno', 'Kitchen reno', {});
 a.note('dw', 'Dishwasher', { body: 'Bought for the [[reno|Kitchen reno]] in March.' });
 a.add('task', 't1', 'Book the service', { notes: 'See [[dw|Dishwasher]]' });
 assert.match(a.mdInline('the [[reno|old name]] plan'), /data-wl="reno"[^>]*>.*Kitchen reno<\/a>/);
 a.R.set('reno', { ...a.R.get('reno'), title: 'Kitchen remodel' });
 assert.match(a.mdInline('the [[reno|Kitchen reno]] plan'), />[^<]*<\/svg>Kitchen remodel<\/a>/);
 assert.match(a.mdInline('[[gone|Old note]]'), /class="wl gone"[^>]*>Old note</);
 assert.doesNotMatch(a.mdInline('[[bad id!|x]]'), /data-wl/);
 same(a.backlinks('dw').map(r => r.id), ['t1']);
 same(a.backlinks('reno').map(r => r.id), ['dw']);
 assert.equal(a.plainText('the [[reno|Kitchen reno]] plan'), 'the Kitchen reno plan');
});

test('A note lists what links to it and what names it without a link, and Link turns a mention into one', () => {
 const a = app();
 a.note('dw', 'Dishwasher', { body: 'Bosch' });
 a.note('reno', 'Kitchen reno', { body: 'The new [[dw|Dishwasher]] goes left of the sink.' });
 a.note('move', 'Moving checklist', { body: '- Pull the dishwasher out\n- Check the hose' });
 a.note('other', 'Dishwashers compared', { body: 'Dishwashers in general' });
 a.U.view = 'pages'; a.U.detail = 'dw';
 const html = a.viewPages();
 assert.match(html, /Linked from <small>1<\/small>/);
 assert.match(html, /The new Dishwasher goes left of the sink\./);
 assert.match(html, /Mentioned without a link <small>1<\/small>/);
 assert.match(html, /data-act="note-link-mention" data-id="move" data-q="dw"/);
 a.click('note-link-mention', 'move', 'dw');
 assert.equal(a.R.get('move').body, '- Pull the [[dw|dishwasher]] out\n- Check the hose');
 same(a.backlinks('dw').map(r => r.id).sort(), ['move', 'reno']);
 assert.doesNotMatch(a.viewPages(), /Mentioned without a link/);
 a.undo();
 assert.equal(a.R.get('move').body, '- Pull the dishwasher out\n- Check the hose');
});

test('Text can’t fake the editor’s placeholders, and mentions skip short or everyday titles', () => {
 const a = app();
 assert.doesNotThrow(() => a.mdInline('odd \u00010\u0001 and \u00000\u0000 text'));
 assert.equal(a.mdInline('a\u0001b'), 'ab');
 a.note('mom', 'Mom', {}); a.note('home', 'Home', {});
 a.note('x', 'Visit', { body: 'Call Mom' });
 for (let i = 0; i < 32; i++) a.note('h' + i, 'Note ' + i, { body: 'Back home by six' });
 a.U.view = 'pages'; a.U.detail = 'mom';
 assert.doesNotMatch(a.viewPages(), /Mentioned without a link/, 'three letters is too short');
 a.U.detail = 'home';
 const html = a.viewPages();
 assert.doesNotMatch(html, /Mentioned without a link/);
 assert.match(html, /comes up in more than 30 notes/);
});
