// Loads app files into a fresh context with just enough of a browser for their pure parts.
'use strict';
const vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');

const el = () => ({ style: {}, classList: { add() {}, remove() {}, contains: () => false }, querySelector: () => null, querySelectorAll: () => [], focus() {}, childNodes: [], children: [] });

// before: code that runs first, such as stubs for functions in files not loaded.
module.exports = function load(files, names, before = '') {
  const store = new Map(), els = {}, on = {};
  const ctx = vm.createContext({
    VESTA: {},
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    document: { documentElement: { setAttribute() {}, removeAttribute() {} }, getElementById: id => els[id] || el(), addEventListener: (t, f) => { (on[t] = on[t] || []).push(f); }, contains: () => false, body: { style: {} } },
    window: { addEventListener() {} },
    location: { hash: '' },
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, CSS: { escape: s => s }, URL, URLSearchParams,
    console,
  });
  const code = before + '\n' + files.map(f => fs.readFileSync(path.join(__dirname, '../app', f), 'utf8')).join('\n');
  // HOME and ME are `let`s, so the test changes them through these.
  // els: elements the test puts in place by id; fire: send an event to the page's listeners.
  const app = vm.runInContext(code + `\n({ ${names.join(', ')}, setHome: h => { HOME = h; }, setMe: id => { ME = id; }, R, U, undo: () => undoFn && undoFn(), setLoaded: () => { loaded = homeLoaded = homeSaved = true; } })`, ctx);
  return Object.assign(app, { els, fire: (t, e) => (on[t] || []).forEach(f => f(e)) });
};
