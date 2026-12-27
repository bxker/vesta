// Stands in for the Claude artifact runtime (claude.use) so the app's own files run
// unchanged when self-hosted. Implements only what the app calls: db (documents, queries
// with where/onSnapshot/docChanges), assets (photo uploads) and downloads.
// In an encrypted household every document and photo is sealed here (vault.js) before it
// leaves, and opened here when it comes back: the rest of the app sees them as they were.
'use strict';
(() => {
  const BASE = '/api/h/' + VESTA.household.id + '/';
  const SEALED = !!VESTA.household.encrypted;
  let vault = null;
  const V = async () => vault || (vault = await Vault.open(await Keys.openHousehold(VESTA.key, VESTA.household.key), VESTA.household.id, 1));
  const versions = new Map(); // path -> the version this device last saw of it
  // A sealed document as kept: sealed/<name> -> {v, text}. null if it can't be opened.
  async function opened(p, d) {
    if (!p.startsWith('sealed/') || !d) return null;
    const name = p.slice(7);
    try { const o = await (await V()).open({ name, version: d.v, text: d.text }); return { path: o.path, data: o.data, version: d.v }; }
    catch (e) { console.warn('a document didn’t open', name); return null; }
  }
  // Each write is the next version. If another device wrote first, this one goes after it.
  async function sealedPut(path, data) {
    const v = await V();
    for (let tries = 0; ; tries++) {
      const version = (versions.get(path) || 0) + 1, s = await v.seal(path, version, data);
      const r = await fetch(BASE + 'sealed?name=' + s.name, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...WRITE }, body: JSON.stringify({ version, text: s.text }) });
      if (r.ok) { if (version > (versions.get(path) || 0)) versions.set(path, version); return; }
      if (r.status !== 409) return fail(r);
      let j = {}; try { j = await r.json(); } catch (e) { }
      if (j.code === 'version' && tries < 3) { versions.set(path, j.version); continue; }
      throw { code: j.code || 'unavailable', message: j.message || 'HTTP 409' };
    }
  }
  const cache = new Map();          // path -> data
  const listeners = new Set();      // { kind, path, filters, prev, next }
  let ready = null;
  const WRITE = { 'X-Vesta': '1' }; // the server refuses writes without it (cross-site protection)
  const parent = p => p.split('/').slice(0, -1).join('/');
  const snapDoc = (path, data, pending) => ({ id: path.split('/').pop(), exists: data != null, data: () => data == null ? undefined : data, metadata: { fromCache: false, hasPendingWrites: !!pending } });
  const OPS = { '==': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b, in: (a, b) => b.includes(a), 'not-in': (a, b) => !b.includes(a), 'array-contains': (a, b) => Array.isArray(a) && a.includes(b) };
  const matches = (l, path) => { const d = cache.get(path); return parent(path) === l.path && d != null && l.filters.every(([f, op, v]) => OPS[op] && OPS[op](d[f], v)); };
  function fire(l, pending) {
    if (l.kind === 'doc') { l.next(snapDoc(l.path, cache.get(l.path) ?? null, pending)); return; }
    const now = new Map(); for (const p of cache.keys()) if (matches(l, p)) now.set(p, cache.get(p));
    const changes = [];
    for (const [p, d] of now) { const was = l.prev.get(p); if (!l.prev.has(p)) changes.push({ type: 'added', doc: snapDoc(p, d, pending) }); else if (was !== d) changes.push({ type: 'modified', doc: snapDoc(p, d, pending) }); }
    for (const [p, d] of l.prev) if (!now.has(p)) changes.push({ type: 'removed', doc: snapDoc(p, d) });
    if (!changes.length && l.started) return;
    l.prev = now; l.started = true;
    const docs = [...now].sort(([a], [b]) => a < b ? -1 : 1).map(([p, d]) => snapDoc(p, d, pending));
    l.next({ docs, size: docs.length, empty: !docs.length, docChanges: () => changes.map((c, i) => ({ ...c, oldIndex: -1, newIndex: i })), metadata: { fromCache: false, hasPendingWrites: !!pending } });
  }
  const touch = (path, pending) => { for (const l of listeners) if (l.kind === 'doc' ? l.path === path : parent(path) === l.path) fire(l, pending); };
  async function load() {
    const r = await fetch(BASE + 'all', { cache: 'no-store' }); if (!r.ok) return fail(r);
    const j = await r.json();
    let docs = Object.entries(j.docs);
    if (SEALED) {
      docs = [];
      for (const [p, d] of Object.entries(j.docs)) {
        const o = await opened(p, d); if (!o) continue;
        if (o.version >= (versions.get(o.path) || 0)) versions.set(o.path, o.version);
        if (o.data != null) docs.push([o.path, o.data]); // null: deleted
      }
    }
    const seen = new Set(docs.map(([p]) => p));
    for (const p of [...cache.keys()]) if (!seen.has(p)) cache.delete(p);
    for (const [p, d] of docs) cache.set(p, Object.freeze(d));
    for (const l of listeners) fire(l);
  }
  // Changes arrive in order, and are opened in that order.
  let queue = Promise.resolve();
  function arrived(m) {
    if (!SEALED) { if (m.data == null) cache.delete(m.path); else cache.set(m.path, Object.freeze(m.data)); touch(m.path); return; }
    queue = queue.then(async () => {
      const o = await opened(m.path, m.data);
      if (!o || o.version < (versions.get(o.path) || 0)) return; // an older copy
      versions.set(o.path, o.version);
      if (o.data == null) cache.delete(o.path); else cache.set(o.path, Object.freeze(o.data));
      touch(o.path);
    });
  }
  // The browser reconnects by itself after a dropped connection, but gives up when the server
  // answers with an error (restarting, or this device was signed out): then look why.
  let dropped = false, tries = 0;
  function listen() {
    const es = new EventSource(BASE + 'events');
    es.onmessage = e => { try { arrived(JSON.parse(e.data)); } catch (err) { } };
    es.onerror = () => { dropped = true; if (es.readyState === 2) setTimeout(async () => { try { await fetch(BASE + 'members', { cache: 'no-store' }).then(out); } catch (e) { } listen(); }, Math.min(30000, 1000 * 2 ** tries++)); };
    es.onopen = () => { tries = 0; if (dropped) { dropped = false; load().catch(() => { }); } };
  }
  function start() {
    if (ready) return ready;
    ready = load();
    listen();
    return ready;
  }
  // Signed out, or no longer in this household: start again from the sign-in page.
  const out = r => { if (r.status === 401 || r.status === 403) location.replace('/'); return r; };
  const fail = async r => { out(r); let j = {}; try { j = await r.json(); } catch (e) { } throw { code: j.code || 'unavailable', message: j.message || 'HTTP ' + r.status }; };
  function docRef(path) {
    return {
      id: path.split('/').pop(), path,
      async get() { await start(); return snapDoc(path, cache.get(path) ?? null); },
      async set(data) { const d = Object.freeze(JSON.parse(JSON.stringify(data))), before = cache.get(path); cache.set(path, d); touch(path, true); if (SEALED) { if (path.startsWith('log/')) changed(d, before); return sealedPut(path, d); } const r = await fetch(BASE + 'doc?path=' + encodeURIComponent(path), { method: 'PUT', headers: { 'Content-Type': 'application/json', ...WRITE }, body: JSON.stringify(d) }); if (!r.ok) return fail(r); },
      async update(data) { const cur = cache.get(path); if (!cur) throw { code: 'invalid_argument', message: 'no such document' }; return this.set({ ...cur, ...data }); },
      async delete() { cache.delete(path); touch(path, true); if (SEALED) return sealedPut(path, null); const r = await fetch(BASE + 'doc?path=' + encodeURIComponent(path), { method: 'DELETE', headers: WRITE }); if (!r.ok) return fail(r); },
      onSnapshot(next, error) { const l = { kind: 'doc', path, filters: [], prev: new Map(), next }; listeners.add(l); start().then(() => fire(l), e => error && error(e)); return () => listeners.delete(l); },
      collection: sub => query(path + '/' + sub, [])
    };
  }
  function query(path, filters) {
    return {
      path,
      where: (f, op, v) => query(path, [...filters, [f, op, v]]),
      orderBy: () => query(path, filters), limit: () => query(path, filters),
      doc: id => docRef(path + '/' + (id || Math.random().toString(36).slice(2) + Date.now().toString(36))),
      async add(data) { const d = docRef(path + '/' + Math.random().toString(36).slice(2) + Date.now().toString(36)); await d.set(data); return d; },
      async get() { await start(); const l = { kind: 'col', path, filters, prev: new Map(), next: s => (l.out = s) }; fire(l); return l.out; },
      onSnapshot(next, error) { const l = { kind: 'col', path, filters, prev: new Map(), next }; listeners.add(l); start().then(() => fire(l), e => error && error(e)); return () => listeners.delete(l); }
    };
  }
  const db = Object.freeze({ doc: docRef, collection: p => query(p, []) });
  /* What someone did, for the others' "changes by others" notifications. In a readable household
     the server works this out (internal/push, OnLog); in an encrypted one this device does, the
     same way, and sends it sealed. */
  const QUIET = new Set(['edited', 'viewed', 'claimed', 'moved', 'snoozed', 'restored']), VERBS = { completed: 'Finished', done: 'Finished', deleted: 'Removed' };
  const GATHER = 60000;
  let pending = [], who = '', gathering = null;
  function changed(now, old) {
    if (!now || !now.who || !Array.isArray(now.entries)) return;
    const key = e => e.t + '|' + e.id + '|' + e.a, seen = new Set(((old && old.entries) || []).map(key));
    const fresh = now.entries.filter(e => e && !seen.has(key(e)) && !QUIET.has(e.a) && e.a && e.title && e.k !== 'home');
    if (!fresh.length) return;
    if (who !== now.who) { pending = []; who = now.who; }
    pending.push(...fresh);
    if (!gathering) gathering = setTimeout(sendChanges, GATHER);
  }
  async function sendChanges() {
    const entries = pending, by = who; pending = []; gathering = null;
    const home = cache.get('home/settings'), p = home && Array.isArray(home.people) && home.people.find(x => x.id === by);
    const lines = entries.map(e => (VERBS[e.a] || e.a[0].toUpperCase() + e.a.slice(1)) + ' ' + e.title + (e.a === 'paid' && e.d ? ' · ' + e.d : ''));
    const body = lines.length <= 5 ? lines.join('\n') : lines.slice(0, 5).join('\n') + `\n+${lines.length - 5} more`;
    const id = Keys.b64(crypto.getRandomValues(new Uint8Array(16)));
    try {
      const text = await (await V()).sealNotice(id, { title: (p && p.name) || 'Someone', body, tag: 'chg-' + by, url: '/#activity' });
      await fetch(BASE + 'notify', { method: 'POST', headers: { 'Content-Type': 'application/json', ...WRITE }, body: JSON.stringify({ id, text }) });
    } catch (e) { console.warn('changes', e); }
  }
  window.VESTA_SEND_CHANGES = () => gathering && (clearTimeout(gathering), sendChanges()); // for tests, and before the page goes
  if (SEALED && typeof document.addEventListener === 'function') document.addEventListener('visibilitychange', () => { if (document.hidden) window.VESTA_SEND_CHANGES(); });

  // Sealed photos: the device picks the id, which the sealed photo is tied to.
  async function uploadSealed(blob, type) {
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    const sealed = await (await V()).sealPhoto(id, type, new Uint8Array(await blob.arrayBuffer()));
    const r = await fetch(BASE + 'assets?id=' + id, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', ...WRITE }, body: sealed });
    if (!r.ok) return fail(r);
    return { ...await r.json(), contentType: type };
  }
  const assets = Object.freeze({ async upload(blob, o = {}) { if (SEALED) return uploadSealed(blob, o.type || blob.type || 'application/octet-stream'); const r = await fetch(BASE + 'assets', { method: 'POST', headers: { 'Content-Type': o.type || blob.type || 'application/octet-stream', ...WRITE }, body: blob }); if (!r.ok) return fail(r); return r.json(); } });
  // A sealed photo, opened: as a Blob, for an <img> (see views2.js, photoSrc).
  const photos = new Map();
  window.VESTA_PHOTO = id => {
    if (!photos.has(id)) photos.set(id, (async () => {
      const r = await fetch('/_blob/' + encodeURIComponent(id)); if (!r.ok) throw new Error('HTTP ' + r.status);
      const p = await (await V()).openPhoto(id, new Uint8Array(await r.arrayBuffer()));
      return new Blob([p.bytes], { type: p.type });
    })().catch(e => { photos.delete(id); throw e; }));
    return photos.get(id);
  };
  // Fill in each sealed photo the app shows: <img data-sealed="id">.
  if (SEALED && typeof MutationObserver !== 'undefined') {
    const fill = img => { if (img.dataset.filled) return; img.dataset.filled = '1'; window.VESTA_PHOTO(img.dataset.sealed).then(b => { img.src = URL.createObjectURL(b); }, () => { img.style.visibility = 'hidden'; }); };
    new MutationObserver(() => document.querySelectorAll('img[data-sealed]:not([data-filled])').forEach(fill)).observe(document.body, { childList: true, subtree: true });
  }
  const downloads = Object.freeze({ async save({ filename, data }) { const b = data instanceof Blob ? data : new Blob([data]); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = filename || 'download'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); } });
  const caps = { db, assets, downloads };
  window.claude = Object.freeze({ use: name => Promise.resolve(caps[name] || null) });
})();
