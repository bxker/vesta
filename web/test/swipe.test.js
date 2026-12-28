'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const load = require('./load');

// Send the same delegated events as a touch starting inside the title button.
function fixture(fields = {}) {
 const a = load(['core.js', 'swipe.js'], ['document', 'window', 'calls', 'lock: () => { readOnly = true; }'], `
  const calls = [];
  function act(action, button) { calls.push([action, button.dataset.id]); }
  function deleteRecord(id) { calls.push(['delete', id]); }
 `);
 const record = { id: 't', type: 'task', title: 'Buy milk', ...fields };
 a.R.set(record.id, record);
 a.window.innerWidth = 390;
 a.window.confirm = () => false;
 let visible = false;
 const tools = { offsetWidth: 144, remove() { visible = false; } };
 a.document.createElement = () => tools;
 const button = { dataset: { id: record.id }, focus() {} };
 const row = {
  isConnected: true, contains: () => true, querySelector: () => button, append() { visible = true; },
  addEventListener() {}, removeEventListener() {}, setPointerCapture() {}, classList: { add() {}, remove() {} }, style: { setProperty() {}, removeProperty() {} }
 };
 const target = { closest: selector => selector === '[data-swipe]' ? null : row };
 const fire = (type, x, y = 50, extra = {}) => a.fire(type, {
  type, target, isPrimary: true, pointerType: 'touch', pointerId: 1, button: 0, clientX: x, clientY: y, ...extra
 });
 const swipe = (dx, dy = 0, end = 'pointerup') => {
  fire('pointerdown', 200);
  fire('pointermove', 200 + dx, 50 + dy);
  fire('lostpointercapture', 200 + dx); // the child loses implicit capture to its row
  fire(end, 200 + dx, 50 + dy, { target: row });
 };
 const tap = action => {
  fire('pointerdown', 280);
  fire('pointerup', 280);
  fire('click', 280, 50, { detail: 1, preventDefault() {}, stopImmediatePropagation() {},
   target: { closest: () => ({ dataset: { swipe: action } }) } });
 };
 return { a, fire, swipe, tap, visible: () => visible };
}

test('vertical scroll, short flicks, wrong direction and cancellations do not open shortcuts', () => {
 const { swipe, visible } = fixture();
 for (const args of [[-40, 80], [-24], [90], [-90, 0, 'pointercancel'], [-90, 0, 'lostpointercapture']]) {
  swipe(...args);
  assert.equal(visible(), false);
 }
});

test('a full swipe never acts, swiping back dismisses and only a fresh tap deletes', () => {
 const { a, fire, swipe, tap, visible } = fixture();
 swipe(-185);
 let stopped = false;
 fire('click', 15, 50, { detail: 1, preventDefault() {}, stopImmediatePropagation() { stopped = true; } });
 assert.equal(stopped, true);
 assert.equal(visible(), true);
 swipe(90);
 assert.equal(visible(), false);
 swipe(-100);
 assert.equal(a.calls.length, 0);
 tap('delete');
 assert.equal(visible(), false);
 assert.equal(a.calls[0].join(), 'delete,t');
});

test('edit opens record sheets, including the separate project and trip editors', () => {
 for (const type of ['task', 'event', 'routine', 'bill', 'meal', 'goal', 'item', 'project', 'trip']) {
  const { a, swipe, tap } = fixture({ type });
  swipe(-90); tap('edit');
  assert.equal(a.calls[0].join(), ['project', 'trip'].includes(type) ? 'edit-rec,t' : 'open-rec,t');
 }
});

test('cancelling protects an entire series, project or trip', () => {
 for (const fields of [{ every: 2 }, { repeat: 'weekly' }, { cadence: 'Daily' }, { type: 'routine' }, { type: 'project' }, { type: 'trip' }]) {
  const { a, swipe, tap } = fixture(fields);
  swipe(-90); tap('delete');
  assert.equal(a.calls.length, 0);
  a.window.confirm = () => true;
  swipe(-90); tap('delete');
  assert.equal(a.calls[0].join(), 'delete,t');
 }
});

test('ignore read-only, unsupported and stale records, including changes while open', () => {
 const { a, swipe, tap, visible } = fixture();
 swipe(-90); a.R.set('t', { ...a.R.get('t'), title: 'Changed' }); tap('delete');
 swipe(-90); a.lock(); tap('delete');
 assert.equal(a.calls.length, 0);
 swipe(-90); assert.equal(visible(), false);
 const packing = fixture({ type: 'pack' });
 packing.swipe(-90); assert.equal(packing.visible(), false);
});

test('shared deletion offers Undo with the original task data', () => {
 const a = load(['core.js', 'actions.js'], ['deleteRecord'], 'function render() {}');
 a.R.set('t', { id: 't', type: 'task', title: 'Book train', project: 'p' });
 a.deleteRecord('t');
 assert.equal(a.R.has('t'), false);
 a.undo();
 assert.equal(a.R.get('t').project, 'p');
 assert.equal(a.R.get('t').title, 'Book train');
});

test('a second finger cancels the gesture and screen edges stay available for navigation', () => {
 const { fire, visible } = fixture();
 fire('pointerdown', 385);
 fire('pointermove', 250);
 fire('pointerup', 250);
 assert.equal(visible(), false);
 fire('pointerdown', 320);
 fire('pointermove', 220);
 assert.equal(visible(), true);
 fire('pointerdown', 50, 100, { isPrimary: false, pointerId: 2 });
 fire('pointerup', 190);
 assert.equal(visible(), false);
});
