// Run with: node --test web/test/*.test.js
// The app's data layer (claude-shim.js) in an encrypted household: nothing readable reaches the
// server, and every device reads back what another wrote. The server here is a stand-in that
// keeps what it is sent the way the real one does (internal/server).
'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs'), path = require('node:path'), nc = require('node:crypto');
const app = f => fs.readFileSync(path.join(__dirname, '../app', f), 'utf8');
const SECRET = 'Dentist at 3pm';
const plain = x => JSON.parse(JSON.stringify(x)); // out of the device's own realm
const { Keys } = vm.runInThisContext(app('keys.js') + '\n({ Keys })');

// What the server keeps, and everything that was sent to it.
function server(encrypted) {
  const docs = new Map(), blobs = new Map(), sent = [], streams = new Set();
  const reply = (status, j) => ({ ok: status < 300, status, json: async () => j, arrayBuffer: async () => j });
  const tell = (p, data) => { for (const s of streams) s.onmessage && s.onmessage({ data: JSON.stringify({ path: p, data }) }); };
  async function fetch(url, o = {}) {
    const u = new URL(url, 'https://vesta'), method = o.method || 'GET';
    let body = o.body;
    if (body instanceof Uint8Array) body = Buffer.from(body).toString('latin1');
    else if (body && typeof body.arrayBuffer === 'function') body = Buffer.from(await body.arrayBuffer()).toString('latin1');
    sent.push(method + ' ' + decodeURIComponent(u.pathname + u.search) + ' ' + (body || ''));
    const route = u.pathname.split('/').slice(4).join('/');
    if (route === 'all') return reply(200, { docs: Object.fromEntries(docs) });
    if (route === 'doc') {
      if (encrypted) return reply(403, { code: 'encrypted' });
      const p = u.searchParams.get('path');
      if (method === 'DELETE') { docs.delete(p); tell(p, null); } else { docs.set(p, JSON.parse(body)); tell(p, JSON.parse(body)); }
      return reply(200, { ok: true });
    }
    if (route === 'sealed') {
      const p = 'sealed/' + u.searchParams.get('name'), j = JSON.parse(body), now = (docs.get(p) || { v: 0 }).v;
      if (j.version !== now + 1) return reply(409, { code: 'version', version: now });
      docs.set(p, { v: j.version, text: j.text }); tell(p, docs.get(p));
      return reply(200, { ok: true });
    }
    if (route.startsWith('assets')) { const id = u.searchParams.get('id') || 'f'.repeat(32); blobs.set(id, body); return reply(200, { id, url: '/_blob/' + id }); }
    if (u.pathname.startsWith('/_blob/')) return reply(200, new Uint8Array(Buffer.from(blobs.get(u.pathname.slice(7)), 'latin1')).buffer);
    return reply(404, {});
  }
  return { docs, blobs, sent, streams, fetch };
}

// One device: the app's own files, run against that server.
async function device(srv, household, accountKey) {
  const ctx = { console, crypto: globalThis.crypto, TextEncoder, TextDecoder, btoa, atob, setTimeout, clearTimeout, Blob, URL, Uint8Array, ArrayBuffer, Promise, JSON, Math, Date, Map, Set, Object, Array, Error, String, Number, Boolean, encodeURIComponent, decodeURIComponent };
  ctx.fetch = srv.fetch;
  ctx.EventSource = function () { srv.streams.add(this); };
  ctx.location = { replace() { } };
  ctx.document = { createElement: () => ({}), body: { appendChild() { } } };
  ctx.window = ctx;
  ctx.VESTA = { household, key: accountKey };
  vm.createContext(ctx);
  for (const f of ['keys.js', 'vault.js', 'claude-shim.js']) vm.runInContext(app(f), ctx);
  return { db: await ctx.claude.use('db'), assets: await ctx.claude.use('assets'), ctx };
}

async function household(encrypted) {
  const accountKey = await Keys.aes(new Uint8Array(nc.randomBytes(32)));
  return { accountKey, h: { id: 'home1', key: await Keys.sealHousehold(accountKey, new Uint8Array(nc.randomBytes(32))), encrypted } };
}

test('nothing readable reaches the server, and another device reads it back', async () => {
  const srv = server(true), { h, accountKey } = await household(true);
  const a = await device(srv, h, accountKey);
  await a.db.doc('items/a').set({ type: 'event', title: SECRET, who: ['p1'] });
  await a.db.doc('home/settings').set({ name: 'Our home', people: [{ id: 'p1', name: 'Ana' }] });
  await a.db.doc('items/a').update({ done: true });
  await a.db.doc('items/b').set({ type: 'task', title: 'Bins' });
  await a.db.doc('items/b').delete();
  for (const s of srv.sent) for (const word of [SECRET, 'items/', 'home/settings', 'Ana', 'Bins']) assert.ok(!s.includes(word), 'sent ' + s.slice(0, 80));
  assert.ok([...srv.docs.keys()].every(k => /^sealed\/[\w-]{22}$/.test(k)));
  const b = await device(srv, h, accountKey);
  assert.deepEqual(plain((await b.db.doc('items/a').get()).data()), { type: 'event', title: SECRET, who: ['p1'], done: true });
  assert.equal((await b.db.doc('items/b').get()).exists, false);
  const items = await b.db.collection('items').where('type', '==', 'event').get();
  assert.deepEqual(plain(items.docs.map(d => d.id)), ['a']);
});

test('two devices writing the same thing: the later one wins, and versions stay in order', async () => {
  const srv = server(true), { h, accountKey } = await household(true);
  const a = await device(srv, h, accountKey), b = await device(srv, h, accountKey);
  await a.db.doc('items/a').get(); await b.db.doc('items/a').get();
  srv.streams.clear(); // neither hears the other
  await a.db.doc('items/a').set({ title: 'From a' });
  await b.db.doc('items/a').set({ title: 'From b' });
  const c = await device(srv, h, accountKey);
  assert.deepEqual(plain((await c.db.doc('items/a').get()).data()), { title: 'From b' });
  assert.equal([...srv.docs.values()][0].v, 2);
});

test('a change from another device arrives opened', async () => {
  const srv = server(true), { h, accountKey } = await household(true);
  const a = await device(srv, h, accountKey), b = await device(srv, h, accountKey);
  const seen = [];
  b.db.doc('items/a').onSnapshot(s => seen.push(s.exists ? s.data().title : null));
  await b.db.doc('items/a').get();
  await a.db.doc('items/a').set({ title: SECRET });
  for (let i = 0; i < 50 && !seen.includes(SECRET); i++) await new Promise(r => setTimeout(r, 10));
  assert.ok(seen.includes(SECRET), JSON.stringify(seen));
});

test('a damaged or swapped document is left out, not shown', async () => {
  const srv = server(true), { h, accountKey } = await household(true);
  const a = await device(srv, h, accountKey);
  await a.db.doc('items/a').set({ title: 'A' });
  await a.db.doc('items/b').set({ title: 'B' });
  const [na, nb] = [...srv.docs.keys()];
  const da = srv.docs.get(na); srv.docs.set(na, srv.docs.get(nb)); srv.docs.set(nb, da);
  const b = await device(srv, h, accountKey);
  assert.equal((await b.db.collection('items').get()).size, 0);
});

test('photos are sealed before they leave, and open again', async () => {
  const srv = server(true), { h, accountKey } = await household(true);
  const a = await device(srv, h, accountKey);
  const bytes = new Uint8Array(nc.randomBytes(2000));
  const r = await a.assets.upload(new Blob([bytes], { type: 'image/jpeg' }), { type: 'image/jpeg' });
  assert.match(r.id, /^[a-f0-9]{32}$/);
  const kept = Buffer.from(srv.blobs.get(r.id), 'latin1');
  assert.ok(!kept.includes(Buffer.from(bytes.slice(0, 64))) && !kept.includes(Buffer.from('image/jpeg')));
  assert.ok(srv.sent.every(s => !s.startsWith('POST') || s.includes('?id=' + r.id)));
  const back = await a.ctx.VESTA_PHOTO(r.id);
  assert.equal(back.type, 'image/jpeg');
  assert.deepEqual(new Uint8Array(await back.arrayBuffer()), bytes);
});

test('a readable household works as before', async () => {
  const srv = server(false), { h, accountKey } = await household(false);
  const a = await device(srv, h, accountKey);
  await a.db.doc('items/a').set({ title: 'Readable' });
  assert.deepEqual(srv.docs.get('items/a'), { title: 'Readable' });
  assert.deepEqual(plain((await (await device(srv, h, accountKey)).db.doc('items/a').get()).data()), { title: 'Readable' });
});

test('what someone did reaches the others sealed, worded as the server words it', async () => {
  const srv = server(true), { h, accountKey } = await household(true);
  const a = await device(srv, h, accountKey);
  await a.db.doc('home/settings').set({ people: [{ id: 'ana', name: 'Ana' }] });
  const log = a.db.doc('log/2027-01-04_ana'), first = { t: 1, a: 'added', k: 'item', id: 'x', title: 'Milk' };
  await log.set({ who: 'ana', entries: [first] });
  await log.set({ who: 'ana', entries: [first, { t: 2, a: 'edited', k: 'item', id: 'x', title: 'Milk' }, { t: 3, a: 'paid', k: 'bill', id: 'b', title: 'Water', d: '$42.50' }, { t: 4, a: 'completed', k: 'task', id: 't', title: 'Mow' }] });
  srv.sent.length = 0;
  await a.ctx.VESTA_SEND_CHANGES();
  assert.equal(srv.sent.length, 1);
  const { id, text } = JSON.parse(srv.sent[0].slice(srv.sent[0].indexOf('{')));
  assert.ok(srv.sent[0].startsWith('POST /api/h/home1/notify ') && !srv.sent[0].includes('Milk'));
  const { Vault } = vm.runInThisContext(app('vault.js') + '\n({ Vault })');
  const v = await Vault.open(await Keys.openHousehold(accountKey, h.key), 'home1', 1);
  assert.deepEqual(await v.openNotice(id, text), { title: 'Ana', body: 'Added Milk\nPaid Water · $42.50\nFinished Mow', tag: 'chg-ana', url: '/#activity' });
});
