'use strict';
/* ================= Notes ================= */
// Notes are `page` items. Folders are `folder` items ({title, parent}), up to three deep, so two
// people can change different folders at once. They used to be a list in home/settings, which
// moveFolders() turns into items once, keeping their ids. Everything here runs on the device.
//
// Where you are is in the address: #pages is Notes itself, #pages-p-<folder> a folder's notes
// (a folder item, or all, attached or none), #pages-p-<note> one note. A phone shows one of the
// three at a time; a wide screen shows them side by side (notes.css).
const PAGE_ICONS = ['page', 'heart', 'plane', 'home', 'coin', 'star', 'book', 'leaf', 'case', 'meal'];
const HOUSE_BOOK = `Everything about the house in one place. No passwords here.

# Filters and sizes
- HVAC filter size:
- Fridge water filter:
- Light bulbs:

# Paint
- Living room:
- Bedrooms:
- Trim and doors:

# Appliances
- Fridge (brand, model, bought):
- Washer and dryer:
- Water heater (installed):
- HVAC (installed, last service):

# Warranties
- Roof:
- Appliances:

# Contacts
- Plumber:
- Electrician:
- HVAC:
- Foundation:
- Handyman:

# Utilities and accounts
- Electric provider:
- Water:
- Internet:
- Trash day:

# Where things are
- Main water shutoff:
- Breaker panel:
- Gas shutoff:`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const FOLDER_DEPTH = 3;
// Places that aren't folders: every note, notes kept on tasks and events, notes in no folder.
const SMART = { all: ['All notes', 'page'], attached: ['Notes on tasks and events', 'link'], none: ['Unfiled', 'page'] };
const SORTS = { edited: 'Date edited', created: 'Date created', title: 'Title' };

// This device's own choices: sort order and which folders are open in the tree.
const NOTES_UI = (() => { try { return { sort: 'edited', open: [], ...JSON.parse(localStorage.getItem('vesta.notes') || '{}') }; } catch (e) { return { sort: 'edited', open: [] }; } })();
const saveNotesUi = () => { try { localStorage.setItem('vesta.notes', JSON.stringify(NOTES_UI)); } catch (e) {} };

/* ---------- folders ---------- */
const byTitle = (a, b) => String(a.title || '').localeCompare(String(b.title || ''));
// Folder items, and any left in home/settings that aren't items yet (until moveFolders runs).
function folders() {
 const out = of('folder');
 for (const f of HOME.folders || []) if (f && f.id && !R.has(f.id)) out.push({ id: f.id, type: 'folder', title: f.name || f.title || 'Folder', parent: '', legacy: true });
 return out.sort(byTitle);
}
const folderById = id => folders().find(f => f.id === id);
// A parent that no longer exists, or that would make a loop, counts as the top. So does one
// that would put this folder a fourth level down, which two devices nesting at once can do.
function parentOf(f, all = folders()) {
 const seen = new Set([f.id]); let p = f.parent;
 while (p) { if (seen.has(p)) return ''; seen.add(p); const x = all.find(y => y.id === p); if (!x) break; p = x.parent; }
 const par = f.parent && all.find(y => y.id === f.parent);
 return par && levelOf(par, all) < FOLDER_DEPTH ? par.id : '';
}
// 1 at the top. parentOf has already ruled out loops, so this ends.
function levelOf(f, all = folders()) { const p = parentOf(f, all); return p ? 1 + levelOf(all.find(y => y.id === p), all) : 1; }
const kidsOf = (pid, all = folders()) => all.filter(f => parentOf(f, all) === pid);
function folderPath(id, all = folders()) {
 const out = []; let f = all.find(x => x.id === id);
 while (f && out.length < 10) { out.unshift(f); const p = parentOf(f, all); f = p ? all.find(x => x.id === p) : null; }
 return out;
}
const pathText = (id, all = folders()) => folderPath(id, all).map(f => f.title).join(' / ');
function subtree(id, all = folders()) { const out = [id]; for (const k of kidsOf(id, all)) out.push(...subtree(k.id, all)); return out; }
// How many levels a folder and its subfolders take: 1 for a folder with none inside.
const heightOf = (id, all = folders()) => 1 + Math.max(0, ...kidsOf(id, all).map(k => heightOf(k.id, all)));
// Whether folder id can go inside `into` ('' is the top): not into itself or its own subfolders,
// and no deeper than three levels.
function canNest(id, into, all = folders()) {
 if (!into) return true;
 if (subtree(id, all).includes(into)) return false;
 return folderPath(into, all).length + heightOf(id, all) <= FOLDER_DEPTH;
}
const folderOf = (p, all = folders()) => (p.folder && all.some(f => f.id === p.folder) ? p.folder : '');
// Turns folders kept in home/settings into folder items, once, with the same ids, so notes stay in
// them. Imports of older backups put folders there too, and come through here.
// The copy in home/settings goes only once every folder item has been saved, so a write that
// fails, or the app closing first, loses nothing: until then folders() still shows that copy.
// Each run saves every folder again, since one written before may never have reached the server.
let migrating = null, migrateFailed = 0;
function migrateFolders() {
 if (migrating) return migrating;
 if (readOnly || !(HOME.folders || []).length) return Promise.resolve(false);
 const saves = HOME.folders.filter(f => f && f.id).map(f => {
  const r = R.get(f.id);
  put(r && r.type === 'folder' ? r : { id: f.id, type: 'folder', title: String(f.name || f.title || 'Folder').slice(0, 40), parent: '' }, false);
  return lastSave;
 });
 migrating = Promise.all(saves).then(() => {
  migrating = null;
  if ((HOME.folders || []).length) { const h = JSON.parse(JSON.stringify(HOME)); delete h.folders; saveHome(h); }
  return true;
 }, () => { migrating = null; migrateFailed = Date.now(); return false; });
 return migrating;
}
// After the screen is drawn, since saving draws it again. After a failed try, wait five minutes:
// a failed write draws the screen again, which would otherwise try again at once.
let movingFolders = false;
function moveFolders() {
 if (movingFolders || migrating || readOnly || !loaded || !(HOME.folders || []).length || Date.now() - migrateFailed < 5 * 60e3) return;
 movingFolders = true;
 setTimeout(() => { movingFolders = false; migrateFolders(); }, 0);
}

/* ---------- notes ---------- */
// Text with each [[id|label]] as the linked item's name today.
const wikiText = t => String(t || '').replace(WIKI, (m, id, label) => { const r = R.get(id); return r ? wikiLabel(r.title) : label; });
// Tags are written in the note itself, like Apple Notes: #word (a heading's "# " doesn't count).
const tagsOf = p => { const out = new Set(); const re = /(^|[\s(])#([\p{L}\p{N}][\p{L}\p{N}_-]{0,39})/gu; let m; const b = String(p.body || '').replace(/\]\([^)]*\)/g, ']'); while ((m = re.exec(b))) out.add(m[2].toLowerCase()); return [...out]; };
// Notes kept on other things, shown here without copying them: they keep their owner and id.
const attachedNotes = () => [...R.values()].filter(r => ['task', 'event', 'routine', 'goal', 'project', 'trip', 'bill'].includes(r.type) && String(r.notes || '').trim())
 .map(r => ({ ...r, body: r.notes, icon: tIcon(r.type), attached: true }));
// The notes in a place. A folder includes its subfolders' notes only when asked (deep).
function notesIn(place, { deep = false, tag = null, all = folders() } = {}) {
 const ids = place && !SMART[place] ? new Set(deep ? subtree(place, all) : [place]) : null;
 let ps = place === 'attached' ? attachedNotes() : pages();
 if (place === 'all' && tag) ps = ps.concat(attachedNotes());
 if (place === 'none') ps = ps.filter(p => !folderOf(p, all));
 else if (ids) ps = ps.filter(p => ids.has(folderOf(p, all)));
 if (tag) ps = ps.filter(p => tagsOf(p).includes(tag));
 return ps;
}
const plainPreview = p => wikiText(p.body).replace(/^[#>\-* \[\]xX0-9.]+/gm, '').replace(/\*\*|~~|__|\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim().slice(0, 140);
function sortNotes(ps, sort = NOTES_UI.sort) {
 const key = sort === 'title' ? (a, b) => String(a.title || 'Untitled').localeCompare(String(b.title || 'Untitled'))
  : sort === 'created' ? (a, b) => (b.createdAt || 0) - (a.createdAt || 0) : (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0);
 return ps.slice().sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || key(a, b));
}
function dateGroup(p, sort = NOTES_UI.sort) {
 if (p.pinned) return 'Pinned';
 const t = sort === 'created' ? p.createdAt : p.updatedAt;
 if (sort === 'title' || !t) return 'Notes';
 const d = new Date(t), dd = diffDays(ymd(d), today());
 if (dd === 0) return 'Today'; if (dd === -1) return 'Yesterday'; if (dd > -7) return 'Previous 7 days'; if (dd > -30) return 'Previous 30 days';
 return d.getFullYear() === new Date().getFullYear() ? MONTHS[d.getMonth()] : String(d.getFullYear());
}
const whenText = p => { if (!p.updatedAt) return ''; const d = new Date(p.updatedAt), dd = diffDays(ymd(d), today()); return dd === 0 ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : dd > -7 ? WDL[d.getDay()] : `${d.getMonth() + 1}/${d.getDate()}/${String(d.getFullYear()).slice(2)}`; };
const placeName = (id, all = folders()) => SMART[id] ? SMART[id][0] : (all.find(f => f.id === id) || {}).title || 'Notes';

// Where the address points: Notes itself, a place's notes, or one note.
function notesAt() {
 const d = U.detail, r = d && R.get(d);
 if (!d) return { at: 'home' };
 if (SMART[d] || (r && r.type === 'folder') || folderById(d)) return { at: 'list', place: d };
 return { at: 'note', note: r && r.type === 'page' ? r : null };
}

/* ---------- the screen ---------- */
function viewPages() {
 moveFolders();
 const all = folders(), where = notesAt();
 if (where.at === 'list') U.pfolder = where.place;
 const cur = SMART[U.pfolder] || all.some(f => f.id === U.pfolder) ? U.pfolder : 'all';
 const n = where.note;
 // A wide screen names the place beside the open note; a phone names the note, which fills it.
 const title = where.at === 'home' ? 'Notes' : where.at === 'list' ? esc(placeName(cur, all))
  : `<span class="nx-wide">${esc(placeName(cur, all))}</span><span class="nx-narrow vh">${esc(n ? n.title || 'Untitled' : 'Notes')}</span>`;
 const f = where.at === 'list' && all.find(x => x.id === cur), path = f ? folderPath(cur, all) : [], up = path.length > 1 ? path[path.length - 2] : null;
 return `<div class="nx" data-at="${where.at}">
<div class="nx-head">${where.at === 'list' ? `<button type="button" class="back nx-up" data-act="nplace" data-id="${esc(up ? up.id : '')}">‹ ${esc(up ? up.title : 'Notes')}</button>` : ''}<div class="headrow"><h1 id="screen-title" tabindex="-1" dir="auto">${title}</h1><button type="button" class="btn sm primary" data-act="new-page">${icon('plus', 16)} New note</button></div></div>
<aside class="nx-tree" aria-label="Folders">${notesTree(cur, all)}</aside>
<section class="nx-list" aria-label="${esc(placeName(cur, all))}">${notesList(cur, all, n)}</section>
<article class="nx-note">${where.at === 'note' ? noteView(n, cur, all) : '<p class="empty nx-pick">Pick a note, or start a new one.</p>'}</article></div>`;
}

function notesTree(cur, all) {
 const open = new Set(NOTES_UI.open);
 const pinned = sortNotes(pages().filter(p => p.pinned)).slice(0, 8);
 const count = id => notesIn(id, { deep: !SMART[id], all }).length;
 const row = (id, name, ic, depth, kids) => `<li><div class="nx-frow d${depth}" data-ndrop="${esc(id)}"${!SMART[id] ? ` draggable="true" data-ndrag="${esc(id)}"` : ''}>${kids ? `<button type="button" class="nx-tw" data-act="nfold" data-id="${esc(id)}" aria-expanded="${open.has(id)}" aria-label="${open.has(id) ? 'Close' : 'Open'} ${esc(name)}">${icon('chevron', 14)}</button>` : '<span class="nx-tw"></span>'}<button type="button" class="nx-fb" data-act="nplace" data-id="${esc(id)}" aria-current="${cur === id && U.detail ? 'true' : 'false'}"><span class="nx-fi">${icon(ic, 19)}</span><span class="nx-fn" dir="auto">${esc(name)}</span><span class="nx-fc">${count(id)}</span></button></div></li>`;
 const branch = (pid, depth) => kidsOf(pid, all).map(f => { const ks = kidsOf(f.id, all).length; return row(f.id, f.title, 'folder', depth, ks) + (ks && open.has(f.id) ? branch(f.id, depth + 1) : ''); }).join('');
 const tags = new Map(); for (const p of [...pages(), ...attachedNotes()]) for (const t of tagsOf(p)) tags.set(t, (tags.get(t) || 0) + 1);
 return `${pinned.length ? `<h2 class="nx-sec">Pinned</h2><div class="nx-pins">${pinned.map(p => `<button type="button" class="nx-pin p${PAGE_ICONS.indexOf(p.icon || 'page') % 5}" data-act="open-rec" data-id="${p.id}"><span class="pi">${icon(p.icon || 'page', 18)}</span><b dir="auto">${esc(p.title || 'Untitled')}</b><small dir="auto">${esc(plainPreview(p)) || 'No text'}</small></button>`).join('')}</div>` : ''}
<h2 class="nx-sec">Folders</h2><ul class="nx-folders">${row('all', SMART.all[0], 'page', 0, 0)}${branch('', 0)}${row('attached', SMART.attached[0], 'link', 0, 0)}${all.length ? row('none', SMART.none[0], 'page', 0, 0) : ''}</ul>
<button type="button" class="linkish nx-newf" data-act="folder-new">${icon('plus', 16)} New folder</button>
${tags.size ? `<h2 class="nx-sec">Tags</h2><div class="ptags">${[...tags].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t, c]) => `<button type="button" class="tagc" data-act="ptag-open" data-id="${esc(t)}" aria-pressed="${U.ptag === t}">#${esc(t)} <span>${c}</span></button>`).join('')}</div>` : ''}`;
}

function notesList(cur, all, open) {
 const f = all.find(x => x.id === cur), path = f ? folderPath(cur, all) : [];
 const tag = U.ptag || null, q = (U.pq || '').trim().toLowerCase();
 let shown = notesIn(cur, { tag, all });
 if (q) shown = shown.filter(p => (p.title + ' ' + (p.body || '')).toLowerCase().includes(q));
 shown = sortNotes(shown);
 const kids = f ? kidsOf(cur, all) : [];
 const canAdd = f && path.length < FOLDER_DEPTH;
 const meta = p => { const bits = []; if (p.attached) bits.push(`${icon(p.icon, 13)} ${esc(recordName(p))}`); else if (cur !== p.folder && folderOf(p, all)) bits.push(`${icon('folder', 13)} ${esc(pathText(folderOf(p, all), all))}`); const ts = tagsOf(p).slice(0, 2); if (ts.length) bits.push(ts.map(t => '#' + esc(t)).join(' ')); return bits.length ? `<span class="nf">${bits.join(' · ')}</span>` : ''; };
 const act = p => p.attached ? 'context-note' : 'open-rec';
 const drag = p => p.attached ? '' : ` draggable="true" data-ndrag="${p.id}"`;
 let list;
 if (!shown.length) list = `<p class="empty" style="margin-top:16px">${q || tag ? 'No notes match.' : cur === 'attached' ? 'Notes you write on tasks, events, bills and projects show up here.' : cur === 'all' ? 'No notes yet. Tap New note to start one.' : kids.length ? 'No notes here yet, only folders.' : 'This folder is empty.'}</p>`;
 else if (U.pview === 'grid') list = `<div class="pages">${shown.map(p => `<button type="button" class="pcard ${p.attached ? tCls(p) : 'p' + PAGE_ICONS.indexOf(p.icon || 'page') % 5}" data-act="${act(p)}" data-id="${p.id}"${drag(p)}><span class="pi">${icon(p.icon || 'page')}</span><span class="tn" dir="auto">${p.pinned ? '★ ' : ''}${esc(p.title || 'Untitled')}</span><span class="nb" dir="auto">${p.attached ? esc(recordName(p)) + ' · ' : ''}${esc(plainPreview(p))}</span></button>`).join('')}</div>`;
 else {
  const groups = []; for (const p of shown) { const g = dateGroup(p); const last = groups[groups.length - 1]; if (last && last[0] === g) last[1].push(p); else groups.push([g, [p]]); }
  list = groups.map(([g, rows]) => `<h3 class="ngroup">${esc(g)}</h3><ul class="nlist">${rows.map(p => `<li><button type="button" class="nrow" data-act="${act(p)}" data-id="${p.id}"${drag(p)}${open && open.id === p.id ? ' aria-current="true"' : ''}><span class="nt" dir="auto">${p.pinned ? icon('star', 14) + ' ' : ''}${esc(p.title || 'Untitled')}</span><span class="nm"><b>${esc(whenText(p))}</b> <span dir="auto">${esc(plainPreview(p)) || 'No additional text'}</span></span>${meta(p)}</button></li>`).join('')}</ul>`).join('');
 }
 return `<div class="nx-lhead"><h2 dir="auto">${esc(placeName(cur, all))}${tag ? ` <small>#${esc(tag)}</small>` : ''}</h2>${f ? `<button type="button" class="linkish" data-act="folder-edit" data-id="${esc(cur)}">Edit folder</button>` : ''}</div>
${path.length > 1 ? `<p class="nx-crumbs">${path.map(x => esc(x.title)).join(' / ')}</p>` : ''}
<div class="inline nx-find"><label class="vh" for="psearch">Search notes</label><input type="search" id="psearch" data-input="pq" placeholder="Search ${esc(placeName(cur, all))}…" value="${esc(U.pq || '')}"></div>
${kids.length || canAdd ? `<div class="nx-subf">${kids.map(k => `<button type="button" data-act="nplace" data-id="${esc(k.id)}" data-ndrop="${esc(k.id)}">${icon('folder', 16)}<span dir="auto">${esc(k.title)}</span> <small>${notesIn(k.id, { deep: true, all }).length}</small></button>`).join('')}${canAdd ? `<button type="button" class="add" data-act="folder-new" data-id="${esc(cur)}">${icon('plus', 16)}Folder</button>` : ''}</div>` : ''}
<div class="nx-bar"><span>${shown.length} ${shown.length === 1 ? 'note' : 'notes'}${tag ? ` · <button type="button" class="linkish" data-act="ptag" data-id="${esc(tag)}">Show all tags</button>` : ''}</span><span><button type="button" class="linkish" data-act="psort" aria-label="Sort by: ${SORTS[NOTES_UI.sort] || SORTS.edited}. Change">${esc(SORTS[NOTES_UI.sort] || SORTS.edited)}</button><span class="seg pseg" role="group" aria-label="View"><button type="button" data-act="pview" data-id="list" aria-pressed="${U.pview !== 'grid'}" aria-label="List">${icon('rows', 18)}</button><button type="button" data-act="pview" data-id="grid" aria-pressed="${U.pview === 'grid'}" aria-label="Gallery">${icon('grid', 18)}</button></span></span></div>
${list}`;
}

function noteView(p, cur, all) {
 const backTo = SMART[cur] || all.some(f => f.id === cur) ? cur : 'all';
 const back = `<button type="button" class="back nx-up nx-noteback" data-act="nplace" data-id="${esc(backTo)}">‹ ${esc(placeName(backTo, all))}</button>`;
 if (!p) return `${back}<p class="empty">This note was deleted. You can restore it from Activity.</p>`;
 const fo = folderOf(p, all);
 return `<div class="nx-ntop">${back}<div class="nx-acts"><button type="button" data-act="page-pin" data-id="${p.id}" aria-pressed="${!!p.pinned}" aria-label="${p.pinned ? 'Unpin' : 'Pin to top'}" title="${p.pinned ? 'Unpin' : 'Pin to top'}">${icon('star', 20)}</button><button type="button" data-act="note-move" data-id="${p.id}" aria-label="Move to a folder" title="Move to a folder">${icon('folder', 20)}</button><button type="button" data-act="note-more" data-id="${p.id}" aria-label="More for this note" title="More">${icon('more', 20)}</button></div></div>
<div class="doc"><form data-form="page-title" data-id="${p.id}" autocomplete="off"><label class="vh" for="ptitle">Title</label><input type="text" id="ptitle" name="title" class="ptitle" value="${esc(p.title)}" placeholder="Untitled" maxlength="120"></form>
<p class="nx-meta"><button type="button" class="nx-fchip" data-act="note-move" data-id="${p.id}">${icon('folder', 14)} ${esc(fo ? pathText(fo, all) : 'No folder')}</button><span>${p.by ? 'Edited by ' + esc(pName(p.by)) + ' · ' : ''}${p.updatedAt ? esc(dayLabel(ymd(new Date(p.updatedAt)))) : ''} <span class="saved" id="saved-${p.id}"></span></span></p>
${tagsOf(p).length ? `<div class="ptags" style="margin:0 0 10px">${tagsOf(p).map(t => `<button type="button" class="tagc" data-act="ptag-open" data-id="${esc(t)}">#${esc(t)}</button>`).join('')}</div>` : ''}
${rte('page-' + p.id, p.body, { big: true, label: p.title || 'Note' })}
${noteLinks(p)}</div>`;
}

/* ---------- links: [[ ]] in the text, links added by hand, and mentions ---------- */
const textField = r => r.type === 'page' ? 'body' : r.type === 'recipe' ? 'steps' : 'notes';
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The title as a whole word, any case. Text already inside a [[ ]] link doesn't count.
const MENTION_MIN = 4, MENTION_MAX = 30;
function mentionAt(text, title) {
 const t = String(title || '').trim(); if (t.length < MENTION_MIN || t === 'Untitled') return -1;
 const m = new RegExp(`(?<![\\p{L}\\p{N}])${reEsc(t)}(?![\\p{L}\\p{N}])`, 'iu').exec(String(text || '').replace(WIKI, m => ' '.repeat(m.length)));
 return m ? m.index : -1;
}
// Other notes, and notes on other things, that name this one without linking to it. A title of
// four letters or more, as a whole word. One that comes up in more than 30 is an everyday word
// (Home, Mom), so those aren't listed.
function mentionsOf(p) {
 const linked = new Set(backlinks(p.id).map(r => r.id)), out = [];
 for (const r of [...pages(), ...attachedNotes()]) {
  if (r.id === p.id || linked.has(r.id) || mentionAt(r.attached ? r.notes : r.body, p.title) < 0) continue;
  out.push(r); if (out.length > MENTION_MAX) return { list: [], many: true };
 }
 return { list: out, many: false };
}
// The line around where one item links to or names another, with that link shown in bold.
function contextOf(r, id, title) {
 const text = String(r[textField(r)] || '');
 let i = text.search(new RegExp(`\\[\\[${reEsc(id)}\\|`)); if (i < 0) i = mentionAt(text, title);
 if (i < 0) return subOf(r);
 const a = text.lastIndexOf('\n', i) + 1, b = text.indexOf('\n', i), line = text.slice(a, b < 0 ? undefined : b);
 return wikiText(line).replace(/^[#>\-* \[\]xX0-9.]+/, '').trim().slice(0, 160);
}
function noteLinks(p) {
 const out = linksOf(p).map(id => R.get(id)), back = backlinks(p.id), { list: ments, many } = mentionsOf(p);
 const row = (r, extra = '') => `<div class="nx-brow">${extra}<button type="button" class="nx-bopen" data-act="${r.attached ? 'context-note' : 'open-rec'}" data-id="${r.id}"><b>${icon(r.type === 'page' ? r.icon || 'page' : tIcon(r.type), 15)}<span dir="auto">${esc(r.title || 'Untitled')}</span></b><span dir="auto">${esc(contextOf(r, p.id, p.title))}</span></button></div>`;
 return `<h2><span>Links</span><button type="button" class="linkish" data-act="pick-link" data-id="${p.id}">${icon('link', 16)} Link something</button></h2>
<div class="links" data-linkbox="${p.id}">${out.map(x => chip(x, true)).join('') || '<p class="note" style="margin:0">Type [[ in the note to link a note, task or event where you write about it.</p>'}</div>
${back.length ? `<h2><span>Linked from <small>${back.length}</small></span></h2><div class="nx-blist">${back.map(r => row(r)).join('')}</div>` : ''}
${many ? `<p class="note">“${esc(p.title)}” comes up in more than ${MENTION_MAX} notes, so those aren’t listed here.</p>` : ''}
${ments.length ? `<h2><span>Mentioned without a link <small>${ments.length}</small></span></h2><div class="nx-blist">${ments.map(r => row(r, `<button type="button" class="nx-blink" data-act="note-link-mention" data-id="${r.id}" data-q="${p.id}" aria-label="Link “${esc(p.title)}” in ${esc(r.title || 'Untitled')}">Link</button>`)).join('')}</div>` : ''}`;
}
// Turns the first mention of a note in another into a [[ ]] link.
function linkMention(srcId, targetId) {
 const src = R.get(srcId), t = R.get(targetId); if (!src || !t) return false;
 const f = textField(src), text = String(src[f] || ''), i = mentionAt(text, t.title); if (i < 0) return false;
 const len = t.title.trim().length, was = text;
 patch(srcId, { [f]: text.slice(0, i) + `[[${t.id}|${wikiLabel(text.slice(i, i + len))}]]` + text.slice(i + len) }, 'edited', 'Linked ' + t.title);
 toast(`Linked in ${src.title || 'Untitled'}`, () => patch(srcId, { [f]: was }, false));
 return true;
}

/* ---------- sheets ---------- */
// One list of every folder, indented, to pick where something goes.
function folderPicker(act, id, here, ok) {
 const all = folders();
 const row = (fid, name, depth) => `<button type="button" class="nx-prow d${depth}" data-act="${act}" data-id="${esc(id)}" data-q="${esc(fid)}"${here === fid ? ' aria-current="true"' : ''}${ok(fid) ? '' : ' disabled'}>${icon(fid ? 'folder' : 'page', 18)}<span dir="auto">${esc(name)}</span>${here === fid ? icon('M5 12.5l4.5 4.5L19 7', 16) : ''}</button>`;
 const branch = (pid, depth) => kidsOf(pid, all).map(f => row(f.id, f.title, depth) + branch(f.id, depth + 1)).join('');
 return `<div class="nx-picker">${row('', 'No folder', 0)}${branch('', 0)}</div>`;
}
function sheetMoveNote(id) {
 const p = R.get(id); if (!p) return;
 U.sheet = { kind: 'note-move', id };
 openSheet(`${shead('Move “' + esc(p.title || 'Untitled') + '”')}${folderPicker('note-move-to', id, folderOf(p), () => true)}<div class="btns"><button type="button" class="btn" data-act="folder-new" data-q="${esc(id)}">${icon('plus', 16)} New folder</button></div>`);
}
function sheetNoteMore(id) {
 const p = R.get(id); if (!p) return;
 U.sheet = { kind: 'note-more', id };
 openSheet(`${shead(esc(p.title || 'Untitled'))}<div class="field"><span>Icon</span><div class="who" role="group" aria-label="Icon">${PAGE_ICONS.map((k, i) => `<button type="button" class="p${i % 5}" data-act="page-icon" data-id="${p.id}" data-q="${k}" aria-pressed="${(p.icon || 'page') === k}" aria-label="${k} icon" style="min-height:44px;padding:0 10px">${icon(k, 20)}</button>`).join('')}</div></div>
<p class="note">Add tags by typing #word anywhere in the note.</p>
<div class="btns"><button type="button" class="btn" data-act="page-pin" data-id="${p.id}">${p.pinned ? 'Unpin' : 'Pin to top'}</button><button type="button" class="btn danger" data-act="note-del" data-id="${p.id}">Delete note</button></div>`);
}
function sheetFolder(id, parent = '', move = '') {
 const all = folders(), f = id ? all.find(x => x.id === id) : null;
 const into = f ? parentOf(f, all) : (all.some(x => x.id === parent) ? parent : '');
 U.sheet = { kind: 'folder', id: id || null, move };
 const opts = ['', ...all.map(x => x.id)].filter(x => !f || canNest(f.id, x, all)).filter(x => f || !x || folderPath(x, all).length < FOLDER_DEPTH);
 openSheet(`${shead(f ? 'Edit folder' : 'New folder')}<form data-form="folder" data-id="${esc(id || '')}" autocomplete="off"><label class="field"><span>Name</span><input type="text" name="name" value="${esc(f ? f.title : '')}" maxlength="40" required placeholder="Recipes, House, Ideas…"></label>
<label class="field"><span>Inside</span><select name="parent">${opts.map(x => `<option value="${esc(x)}"${x === into ? ' selected' : ''}>${x ? esc(pathText(x)) : 'Notes (top level)'}</option>`).join('')}</select></label>
<div class="btns"><button type="submit" class="btn primary">${f ? 'Save' : 'Add folder'}</button>${f ? `<button type="button" class="btn danger" data-act="folder-del" data-id="${esc(f.id)}">Delete folder</button>` : ''}</div>${f ? '<p class="note">Deleting a folder keeps what’s in it: its notes and folders move up one level.</p>' : `<p class="note">Folders can go three levels deep.</p>`}</form>`);
}

/* ---------- what a tap does ---------- */
function moveNote(id, to) {
 const p = R.get(id); if (!p || (folderOf(p) || '') === to) return false;
 const was = p.folder || '';
 patch(id, { folder: to }, false);
 toast(to ? 'Moved to ' + pathText(to) : 'Moved out of folders', () => patch(id, { folder: was }, false));
 return true;
}
function nestFolder(id, into) {
 const all = folders(), f = all.find(x => x.id === id); if (!f || f.legacy || parentOf(f, all) === into) return false;
 if (!canNest(id, into, all)) { toast(subtree(id, all).includes(into) ? 'A folder can’t go inside itself.' : 'Folders can go three levels deep.'); return false; }
 const was = f.parent || '';
 patch(id, { parent: into }, false);
 toast(into ? `Moved “${f.title}” into ${pathText(into)}` : `Moved “${f.title}” to the top`, () => patch(id, { parent: was }, false));
 return true;
}
function deleteFolder(id) {
 const all = folders(), f = all.find(x => x.id === id); if (!f || f.legacy) return;
 const up = parentOf(f, all), kids = kidsOf(id, all), inIt = pages().filter(p => p.folder === id);
 kids.forEach(k => patch(k.id, { parent: up }, false));
 inIt.forEach(p => patch(p.id, { folder: up }, false));
 del(id);
 U.pfolder = up || 'all';
 closeSheet(); go('pages', up || 'all');
 const moved = inIt.length + kids.length;
 toast(`Deleted “${f.title}”` + (moved ? `. What was in it is in ${up ? pathText(up) : 'Notes'} now.` : ''), () => { put(f, 'restored'); kids.forEach(k => patch(k.id, { parent: id }, false)); inIt.forEach(p => patch(p.id, { folder: id }, false)); });
}
function newNote() {
 closeSheet();
 const all = folders(), cur = U.pfolder;
 const fo = all.some(f => f.id === cur) ? cur : '';
 U.ptag = null; U.pq = '';
 if (!fo && cur !== 'all') U.pfolder = 'all';
 const p = put({ id: uid('pg'), type: 'page', title: '', body: '', icon: 'page', folder: fo, createdAt: Date.now(), links: [] }, 'added');
 go('pages', p.id); setTimeout(() => { const t = $('ptitle'); if (t) t.focus(); }, 50);
}
const NOTES_ACT = {
 'new-page': () => newNote(),
 nplace: (el, id) => { U.ptag = null; U.pq = ''; go('pages', id || undefined); },
 nfold: (el, id) => { const s = new Set(NOTES_UI.open); if (s.has(id)) s.delete(id); else s.add(id); NOTES_UI.open = [...s]; saveNotesUi(); render(); },
 pfolder: (el, id) => NOTES_ACT.nplace(el, id),
 ptag: (el, id) => { U.ptag = U.ptag === id ? null : id; render(); },
 'ptag-open': (el, id) => { U.ptag = id; U.pq = ''; closeSheet(); go('pages', 'all'); },
 pview: (el, id) => { U.pview = id; saveUi(); render(); },
 psort: () => { const ks = Object.keys(SORTS); NOTES_UI.sort = ks[(ks.indexOf(NOTES_UI.sort) + 1) % ks.length]; saveNotesUi(); render(); },
 'folder-new': (el, id) => sheetFolder(null, id || '', el.dataset.q || ''),
 'folder-edit': (el, id) => sheetFolder(id),
 'folder-del': (el, id) => deleteFolder(id),
 'page-icon': (el, id) => { patch(id, { icon: el.dataset.q }, false); if (U.sheet && U.sheet.kind === 'note-more') sheetNoteMore(id); },
 'page-pin': (el, id) => { const p = R.get(id); if (!p) return; patch(id, { pinned: !p.pinned }, 'edited', p.pinned ? 'Unpinned' : 'Pinned'); if (U.sheet && U.sheet.kind === 'note-more') closeSheet(); },
 'note-move': (el, id) => sheetMoveNote(id),
 'note-move-to': (el, id) => { closeSheet(); moveNote(id, el.dataset.q || ''); },
 'note-more': (el, id) => sheetNoteMore(id),
 'note-link-mention': (el, id) => linkMention(id, el.dataset.q),
 'note-del': (el, id) => { closeSheet(); const r = del(id); go('pages', U.pfolder || 'all'); if (r) toast('Deleted ' + (r.title || 'note'), () => put(r, 'restored')); }
};
const NOTES_FORM = {
 folder: (f, v) => {
  const name = v('name').slice(0, 40); if (!name) return;
  const all = folders(), id = f.dataset.id, ex = id && all.find(x => x.id === id), parent = v('parent');
  if (ex) {
   if (ex.legacy) { toast('One moment, the folders are still being set up.'); return; }
   if (ex.title !== name) patch(id, { title: name }, 'edited', 'Renamed');
   if ((ex.parent || '') !== parent) nestFolder(id, parent); else toast('Saved');
   closeSheet(); return;
  }
  const into = all.some(x => x.id === parent) && folderPath(parent, all).length < FOLDER_DEPTH ? parent : '';
  const nf = put({ id: uid('fd'), type: 'folder', title: name, parent: into }, 'added');
  if (into) { NOTES_UI.open = [...new Set([...NOTES_UI.open, ...folderPath(into, all).map(x => x.id)])]; saveNotesUi(); }
  const moving = U.sheet && U.sheet.move && R.get(U.sheet.move);
  closeSheet();
  if (moving) moveNote(moving.id, nf.id); else { go('pages', nf.id); toast('Folder added'); }
 },
 'page-title': (f, v) => { patch(f.dataset.id, { title: v('title') || 'Untitled' }, 'edited'); f.querySelector('input').blur(); }
};

/* ---------- drag a note or folder onto a folder (mouse) ---------- */
document.addEventListener('dragstart', e => { const c = e.target.closest && e.target.closest('[data-ndrag]'); if (c) { e.dataTransfer.setData('application/x-vesta-note', c.dataset.ndrag); e.dataTransfer.effectAllowed = 'move'; } });
document.addEventListener('dragover', e => { const t = e.target.closest && e.target.closest('[data-ndrop]'); if (t && [...e.dataTransfer.types].includes('application/x-vesta-note')) { e.preventDefault(); document.querySelectorAll('.nx .hot').forEach(x => x !== t && x.classList.remove('hot')); t.classList.add('hot'); } });
document.addEventListener('dragleave', e => { const t = e.target.closest && e.target.closest('[data-ndrop]'); if (t && !t.contains(e.relatedTarget)) t.classList.remove('hot'); });
document.addEventListener('drop', e => {
 const t = e.target.closest && e.target.closest('[data-ndrop]'); if (!t) return;
 const id = e.dataTransfer.getData('application/x-vesta-note'); if (!id) return;
 e.preventDefault(); t.classList.remove('hot');
 const to = t.dataset.ndrop, r = R.get(id), target = to === 'none' || to === 'all' ? '' : to;
 if (to === 'attached' || (target && !folderById(target))) return;
 if (r && r.type === 'page') moveNote(id, target);
 else if (r && r.type === 'folder' && id !== target) nestFolder(id, target);
});
