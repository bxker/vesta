'use strict';
/* ================= search ================= */
// Looks through everything this household has, on the device: nothing is asked of the server,
// so it goes on working once the server can't read the data.

// One folded letter for each letter, so a place in the folded text is the same place in the text.
const foldText = s => Array.from(s, c => (c.normalize('NFD').replace(/\p{M}/gu, '') || c).toLowerCase()[0] || c).join('');
const plainText = s => String(s).replace(/\[\[[A-Za-z0-9_-]{1,64}\|([^\]\n]*)\]\]/g, '$1').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|~~|__|\*(?=\S)|(?<=\S)\*|^[#>\-*\s]+(\[[ xX]\]\s*)?/gm, '').replace(/\s+/g, ' ').trim();

// The words of a record besides its title: notes, places, ingredients, quotes and so on. Not ids,
// dates, photos or choices from a menu.
const UNSEARCHED = new Set(['id', 'type', 'title', 'links', 'who', 'list', 'project', 'trip', 'folder', 'icon', 'cover', 'photo', 'photos', 'image', 'images', 'url', 'kind', 'unit', 'repeat', 'status', 'priority', 'cadence', 'alert', 'recent', 'history', 'log', 'cook', 'uid', 'createdBy', 'updatedBy', 'doneBy', 'lastBy', 'by']);
function wordsOf(v, out = [], depth = 0) {
 if (typeof v === 'string') { if (v && !/^\d{4}-\d\d(-\d\d)?$|^\d\d:\d\d$|^\/_blob\//.test(v)) out.push(plainText(v)); }
 else if (v && typeof v === 'object' && depth < 4) for (const [k, x] of Object.entries(v)) if (Array.isArray(v) || !UNSEARCHED.has(k)) wordsOf(x, out, depth + 1);
 return out;
}

// Every word has to be there somewhere. Best first: the title starts with it, the title has it,
// then the rest; open things before finished ones, newer before older.
function searchAll(q) {
 const words = foldText(q).split(/\s+/).filter(Boolean); if (!words.length) return [];
 const found = [];
 for (const r of R.values()) {
  if (!TYPE[r.type]) continue;
  const title = r.title || '', t = foldText(title), rest = wordsOf(r), all = t + '\n' + rest.map(foldText).join('\n');
  if (!words.every(w => all.includes(w))) continue;
  const inTitle = words.every(w => t.includes(w));
  const rank = (t.startsWith(words[0]) ? 0 : inTitle ? 1 : words.some(w => t.includes(w)) ? 2 : 3) + (r.done || r.paidFor || r.status === 'Done' ? 0.5 : 0);
  found.push({ r, rank, title, text: inTitle ? '' : rest.find(x => words.some(w => !t.includes(w) && foldText(x).includes(w))) || '' });
 }
 return found.sort((a, b) => a.rank - b.rank || (b.r.updatedAt || 0) - (a.r.updatedAt || 0) || a.title.localeCompare(b.title));
}
function markWords(s, words) {
 const cs = Array.from(s), f = foldText(s), on = new Array(cs.length).fill(false);
 for (const w of words) for (let i = f.indexOf(w); i >= 0; i = f.indexOf(w, i + w.length)) on.fill(true, i, i + w.length);
 let out = '', open = false;
 cs.forEach((c, i) => { if (on[i] !== open) { out += on[i] ? '<mark>' : '</mark>'; open = on[i]; } out += esc(c); });
 return out + (open ? '</mark>' : '');
}
// Some of the text around the first match.
function snippet(s, words) {
 const cs = Array.from(s), f = foldText(s), i = Math.min(...words.map(w => f.indexOf(w)).filter(x => x >= 0)), from = i > 40 ? f.lastIndexOf(' ', i - 25) + 1 : 0;
 return (from ? '…' : '') + markWords(cs.slice(from, from + 140).join(''), words) + (from + 140 < cs.length ? '…' : '');
}
function whereIs(r) {
 const inside = R.get(r.type === 'item' ? r.list : r.type === 'pack' ? r.trip : r.project), sub = subOf(r), name = recordName(r);
 return [name, sub !== name && sub, inside && 'in ' + inside.title, (r.type === 'item' || r.type === 'pack') && r.done && !isPlainList(inside) && 'done'].filter(Boolean).join(' · ');
}
const SEARCH_MAX = 50;
function searchResults() {
 const q = (U.sq || '').trim(); if (!q) return '<p class="note">Finds tasks, events, lists, notes, bills, trips, recipes and everything else in this household.</p>';
 const words = foldText(q).split(/\s+/).filter(Boolean), found = searchAll(q);
 if (!found.length) return `<p class="empty" role="status">Nothing found for “${esc(q)}”.</p>`;
 return `<p class="note" role="status">${found.length > SEARCH_MAX ? `The first ${SEARCH_MAX} of ${found.length}. Add a word to narrow it down.` : found.length === 1 ? '1 result' : found.length + ' results'}</p><ul class="cards">${found.slice(0, SEARCH_MAX).map(({ r, title, text }) => `<li class="card hit ${tCls(r)}"><span class="kind">${icon(tIcon(r.type))}</span><button type="button" class="body" data-act="open-rec" data-id="${esc(r.id)}"><span class="ttl" dir="auto">${markWords(title || 'Untitled', words)}</span><span class="sub">${esc(whereIs(r))}</span>${text ? `<span class="snip" dir="auto">${snippet(text, words)}</span>` : ''}</button></li>`).join('')}</ul>`;
}
function viewSearch() {
 return `<h1 id="screen-title" tabindex="-1">Search</h1><div class="inline"><label class="vh" for="sq">Search everything</label><input type="text" inputmode="search" enterkeyhint="search" autocomplete="off" autocapitalize="none" id="sq" placeholder="Search everything…" value="${esc(U.sq || '')}"></div><div id="sq-out">${searchResults()}</div>`;
}
// Within the tap itself, or an iPhone won't show the keyboard.
function openSearch() { U.sq = ''; if (location.hash !== '#search') history.pushState(null, '', '#search'); route(); $('sq').focus(); }
document.addEventListener('input', e => { if (e.target.id === 'sq') { U.sq = e.target.value; $('sq-out').innerHTML = searchResults(); } });
document.addEventListener('keydown', e => { if (e.target.id === 'sq' && e.key === 'Enter') e.target.blur(); });
