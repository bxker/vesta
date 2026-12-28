// Run with: node --test web/test/*.test.js
// Chores (house jobs by room) and the household's shared weekly points (#62).
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const load = require('./load');
const plain = x => JSON.parse(JSON.stringify(x));
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const local = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return local(d); };
const home = (points, ids = ['ana', 'ben']) => ({ name: 'Home', people: ids.map((id, i) => ({ id, name: id[0].toUpperCase() + id.slice(1), c: i })), ...(points ? { points } : {}) });
const job = o => ({ id: 'rt_sink', type: 'routine', title: 'Wipe sink', every: 1, unit: 'weeks', area: 'Bathroom', effort: 'medium', next: day(0), who: [], ...o });
// The whole app but views2.js, which only draws; render is a stub, RESET_STEPS is views2.js's.
const app = zone => load(['core.js', 'editor.js', 'views1.js', 'sheets.js', 'actions.js'],
  ['routineDone', 'finishTask', 'act', 'credit', 'uncredit', 'awardId', 'awardKey', 'awardsIn', 'weekPoints', 'thisWeek', 'addDays', 'targetFor', 'homeDay', 'pointsNote', 'viewChores', 'choreCard', 'card', 'U'],
  `function render() {} const RESET_STEPS = ['Look back', 'Done'];${zone ? ` window.VESTA_NOTICES = { state: { status: { zone: ${JSON.stringify(zone)} } } };` : ''}`);
const press = (a, act, id, more = {}) => a.act(act, { dataset: { id, ...more }, closest: () => null });

test('a job’s status and a room’s are words, worst first', () => {
  const a = load(['core.js'], ['choreState', 'roomState', 'choreRooms', 'CHORE_STATE']);
  const t = '2027-01-12';
  assert.equal(a.choreState(job({ next: '2027-01-11' }), t), 'late');
  assert.equal(a.choreState(job({ next: '2027-01-12' }), t), 'soon');
  assert.equal(a.choreState(job({ next: '2027-01-14' }), t), 'soon');
  assert.equal(a.choreState(job({ next: '2027-01-15' }), t), 'ok');
  assert.equal(a.choreState(job({ next: '' }), t), 'ok');
  assert.deepEqual(plain(a.CHORE_STATE), { late: 'Overdue', soon: 'Due soon', ok: 'Up to date' });
  const rooms = a.choreRooms([
    job({ id: 'a', area: 'Kitchen', next: '2027-02-01' }), job({ id: 'b', area: '', next: '2027-01-01' }),
    job({ id: 'c', area: 'Bathroom', next: '2027-01-20' }), job({ id: 'd', area: 'Bathroom', next: '2027-01-10' }),
    job({ id: 'e', area: ' Kitchen ', next: '2027-01-13' }),
  ], t);
  assert.deepEqual(plain(rooms.map(g => [g.room, g.state, g.jobs.map(r => r.id)])),
    [['Bathroom', 'late', ['d', 'c']], ['Kitchen', 'soon', ['e', 'a']], ['', 'late', ['b']]]);
});

test('with ten minutes, the most urgent overdue or due-soon jobs that fit, three at most', () => {
  const a = load(['core.js'], ['choreSuggest']);
  const t = '2027-01-12';
  const js = [
    job({ id: 'big', effort: 'large', next: '2027-01-01' }), job({ id: 'unset', effort: '', next: '2027-01-02' }),
    job({ id: 's1', effort: 'small', next: '2027-01-20' }), job({ id: 's2', effort: 'small', next: '2027-01-05' }),
    job({ id: 'm1', effort: 'medium', next: '2027-01-03' }),
  ];
  assert.deepEqual(plain(a.choreSuggest(js, 10, t).map(r => r.id)), ['s2']);
  assert.deepEqual(plain(a.choreSuggest(js, 30, t).map(r => r.id)), ['unset']);
  assert.deepEqual(plain(a.choreSuggest(js, 60, t).map(r => r.id)), ['big']);
  assert.deepEqual(plain(a.choreSuggest(js.filter(r => r.id !== 'big'), 60, t).map(r => r.id)), ['unset', 'm1']);
  // a job not due yet is never offered, so nobody is nudged to tick it early
  assert.deepEqual(plain(a.choreSuggest([job({ id: 'later', effort: 'small', next: '2027-03-01' }), job({ id: 'soon', effort: 'small', next: '2027-01-14' })], 60, t).map(r => r.id)), ['soon']);
  assert.equal(a.choreSuggest([job({ id: 'x', effort: 'small' }), job({ id: 'y', effort: 'small' }), job({ id: 'z', effort: 'small' }), job({ id: 'w', effort: 'small' })], 60, t).length, 3);
});

test('Wipe sink in Bathroom: found in Chores, done there, and House shows the same job', () => {
  const a = app(); a.setHome(home(null)); a.setMe('ana');
  a.R.set('rt_sink', job({ effort: 'small', next: day(-1) }));
  let v = text(a.viewChores());
  assert.match(v, /Bathroom Overdue/);
  assert.match(v, /Wipe sink Overdue · was due Yesterday · Anyone can take it · Small/);
  assert.match(v, /I’ll take it/);
  a.routineDone('rt_sink');
  const r = a.R.get('rt_sink');
  assert.equal(r.next, day(7));
  assert.equal(r.lastBy, 'ana');
  v = text(a.viewChores());
  assert.match(v, /Bathroom Up to date/);
  assert.match(v, /Wipe sink Up to date · next .* · last Today by Ana/);
  // the House tab's card is drawn from the same record
  assert.match(text(a.card({ k: 'routine', r })), /Next .* · every week · Bathroom · last /);
  // with scoring off nothing about points shows, and nothing was awarded
  assert.doesNotMatch(v, /\bpoints?\b.*this week|of 10 points/);
  assert.equal(a.awardsIn(a.thisWeek()).length, 0);
});

test('picking up an unassigned job gives it to you and earns nothing', () => {
  const a = app(); a.setHome(home({ on: true })); a.setMe('ben');
  a.R.set('rt_sink', job());
  press(a, 'chore-take', 'rt_sink');
  assert.deepEqual(plain(a.R.get('rt_sink').who), ['ben']);
  assert.doesNotMatch(text(a.choreCard(a.R.get('rt_sink'))), /take it/);
  assert.equal(a.weekPoints(a.thisWeek()), 0);
  a.undo();
  assert.deepEqual(plain(a.R.get('rt_sink').who), []);
  // turns work as before, and skipping or swapping a turn earns nothing either
  a.R.set('rt_bins', job({ id: 'rt_bins', title: 'Bins', turns: ['ana', 'ben'], who: ['ana'] }));
  a.act('turn-skip', { dataset: { id: 'rt_bins' } });
  assert.deepEqual(plain(a.R.get('rt_bins').who), ['ben']);
  a.act('turn-give', { dataset: { id: 'rt_bins', q: 'ana' } });
  assert.deepEqual(plain([a.R.get('rt_bins').who, a.R.get('rt_bins').turnOf]), [['ana'], 'ben']);
  assert.match(text(a.choreCard(a.R.get('rt_bins'))), /Ana is doing your turn, swapped · then you in place of Ana/);
  assert.equal(a.weekPoints(a.thisWeek()), 0);
  // after the trade, the points go to whoever actually did the chore
  a.setMe('ana'); a.routineDone('rt_bins');
  assert.deepEqual(plain(a.awardsIn(a.thisWeek()).map(x => [x.title, x.pts, x.by])), [['Bins', 2, 'ana']]);
  assert.deepEqual(plain(a.R.get('rt_bins').who), ['ben']); // Ben does Ana's next turn, as traded
});

test('a 2-point chore, a task, a habit check-in and the Sunday reset make 5, and each is explained', () => {
  const a = app(); a.setHome(home({ on: true })); a.setMe('ana');
  a.R.set('rt_sink', job({ effort: 'medium' }));
  a.R.set('tk_1', { id: 'tk_1', type: 'task', title: 'Call the plumber', due: day(0), who: [], done: false });
  a.R.set('g_1', { id: 'g_1', type: 'goal', title: 'Walk', cadence: 'Daily', status: 'In progress', log: {} });
  assert.equal(a.weekPoints(a.thisWeek()), 0);
  a.routineDone('rt_sink');
  a.finishTask('tk_1');
  press(a, 'habit', 'g_1');
  press(a, 'reset-done');
  const w = a.thisWeek();
  assert.equal(a.weekPoints(w), 5);
  assert.deepEqual(plain(a.awardsIn(w).map(x => [x.kind, x.title, x.pts, x.by])),
    [['routine', 'Wipe sink', 2, 'ana'], ['task', 'Call the plumber', 1, 'ana'], ['habit', 'Walk', 1, 'ana'], ['reset', 'Sunday reset', 1, 'ana']]);
  const v = text(a.viewChores());
  assert.match(v, /This week, together 5 of 10 points 5 more to reach this week’s target/);
  assert.match(v, /What counted this week \(4\) Wipe sink Chore · Today · Ana \+2 Call the plumber Task · Today · Ana \+1 Walk Habit · Today · Ana \+1 Weekly review Today · Ana \+1/);
  // no ranking: nobody's total is shown
  assert.doesNotMatch(v, /Ana: \d|Ana \d+ points/);
});

test('two devices, a retry or reopening the reset award an occurrence once', () => {
  const a = app(); a.setHome(home({ on: true })); a.setMe('ana');
  const r = job({ next: '2027-01-04' });
  // two devices make the same id for the same occurrence, so their writes are one document
  assert.equal(a.awardId(a.awardKey('routine', r.id, r.next)), 'aw_routine_rt_sink_2027-01-04');
  assert.ok(a.credit('routine', r, r.next, 2));
  assert.equal(a.credit('routine', r, r.next, 2), null); // the retry, or the other device once synced
  assert.equal(a.awardsIn(a.thisWeek()).length, 1);
  press(a, 'reset-done'); press(a, 'reset-done');
  assert.equal(a.weekPoints(a.thisWeek()), 3);
  // a habit ticked, unticked and ticked again in the same period: one award
  a.R.set('g_1', { id: 'g_1', type: 'goal', title: 'Walk', cadence: 'Weekly', status: 'In progress', log: {} });
  press(a, 'habit', 'g_1'); press(a, 'habit', 'g_1');
  assert.equal(a.weekPoints(a.thisWeek()), 3);
  press(a, 'habit', 'g_1');
  assert.equal(a.weekPoints(a.thisWeek()), 4);
  // a goal: editing progress earns nothing; Done earns once, even after undone and done again
  a.R.set('g_2', { id: 'g_2', type: 'goal', title: 'Paint the shed', status: 'In progress', progress: 20 });
  press(a, 'goal-done', 'g_2'); press(a, 'goal-done', 'g_2'); press(a, 'goal-done', 'g_2');
  assert.equal(a.weekPoints(a.thisWeek()), 5);
});

test('a house job ticked twice the same day, from two phones or by a double tap, earns once', () => {
  const a = app(); a.setHome(home({ on: true })); a.setMe('ana');
  a.R.set('rt_bath', job({ id: 'rt_bath', title: 'Clean the bath', effort: 'large', next: day(0) }));
  a.routineDone('rt_bath');
  a.setMe('ben'); // the second phone, once synced: next is a week out now
  a.routineDone('rt_bath');
  assert.equal(a.weekPoints(a.thisWeek()), 3);
  assert.deepEqual(plain(a.awardsIn(a.thisWeek()).map(x => [x.kind, x.pts, x.by])), [['routine', 3, 'ana']]);
  // the award belongs to the day it was done, so next week's real tick isn't blocked by it
  assert.equal(a.awardsIn(a.thisWeek())[0].key, `routine_rt_bath_${a.homeDay()}`);
});

test('undo takes back the award it made, and doing it again restores only that one', () => {
  const a = app(); a.setHome(home({ on: true })); a.setMe('ana');
  a.R.set('rt_sink', job({ effort: 'large', next: '2027-01-04' }));
  a.routineDone('rt_sink');
  const id = a.awardId(a.awardKey('routine', 'rt_sink', a.homeDay()));
  assert.equal(a.R.get(id).pts, 3);
  a.undo();
  assert.equal(a.R.has(id), false);
  assert.equal(a.R.get('rt_sink').next, '2027-01-04');
  a.routineDone('rt_sink');
  assert.deepEqual(plain(a.awardsIn(a.thisWeek()).map(x => x.id)), [id]);
  // a one-off task: done, undone through its tick, done again
  a.R.set('tk_1', { id: 'tk_1', type: 'task', title: 'Fix the gate', due: '', who: [], done: false });
  a.finishTask('tk_1'); a.finishTask('tk_1'); a.finishTask('tk_1');
  assert.equal(a.weekPoints(a.thisWeek()), 4);
  a.undo();
  assert.equal(a.weekPoints(a.thisWeek()), 3);
  assert.equal(a.R.get('tk_1').done, false);
});

test('a new occurrence earns again', () => {
  const a = app(); a.setHome(home({ on: true })); a.setMe('ana');
  a.R.set('tk_2', { id: 'tk_2', type: 'task', title: 'Water plants', due: day(0), from: day(0), every: 1, unit: 'days', who: [], done: false });
  a.finishTask('tk_2');
  assert.equal(a.R.get('tk_2').due, day(1));
  a.finishTask('tk_2'); // done early: tomorrow's occurrence
  assert.equal(a.R.get('tk_2').due, day(2));
  const keys = [...a.R.values()].filter(x => x.type === 'award').map(x => x.key).sort();
  assert.deepEqual(keys, [`task_tk_2_${day(0)}`, `task_tk_2_${day(1)}`]);
});

test('weeks start on Monday in the household’s time zone, and an ended week keeps what it earned', () => {
  // 23:30 UTC on Sunday 3 January is Monday morning in Auckland: a new week there
  const ms = Date.UTC(2027, 0, 3, 23, 30);
  assert.equal(app('Pacific/Auckland').homeDay(ms), '2027-01-04');
  assert.equal(app('America/Los_Angeles').homeDay(ms), '2027-01-03');
  assert.equal(app('Not/AZone').homeDay(ms).length, 10); // a zone it can't read: this device's day
  // asked for at start and kept: known before the prepared reminders have run
  const kept = load(['core.js'], ['homeDay'], "VESTA.household = { id: 'h1' }; localStorage.setItem('vesta.zone.h1', 'Pacific/Auckland');");
  assert.equal(kept.homeDay(ms), '2027-01-04');
  // another household on the same device doesn't take h1's zone
  const other = load(['core.js'], ['homeDay'], "VESTA.household = { id: 'h2' }; localStorage.setItem('vesta.zone.h1', 'Pacific/Auckland');");
  assert.equal(other.homeDay(ms), (() => { const d = new Date(ms); return local(d); })());

  const a = app(); a.setHome(home({ on: true, targets: { '2026-12-28': 12 } })); a.setMe('ana');
  const last = a.addDays(a.thisWeek(), -7);
  a.R.set('aw_task_tk_9_once', { id: 'aw_task_tk_9_once', type: 'award', key: 'task_tk_9_once', kind: 'task', item: 'tk_9', title: 'Old', pts: 1, day: last, week: last, by: 'ana' });
  a.R.set('tk_9', { id: 'tk_9', type: 'task', title: 'Old', done: true, doneBy: 'ana' });
  a.finishTask('tk_9'); // reopened in a later week
  assert.equal(a.R.has('aw_task_tk_9_once'), true);
  assert.equal(a.weekPoints(last), 1);
  a.finishTask('tk_9'); // done again: already counted, in its own week
  assert.equal(a.weekPoints(a.thisWeek()), 0);
  // targets carry forward from the last one set
  assert.equal(a.targetFor('2026-12-21'), 10);
  assert.equal(a.targetFor('2026-12-28'), 12);
  assert.equal(a.targetFor('2027-03-01'), 12);
});

test('next week’s target can be set ahead, and reaching the target is celebrated once', () => {
  const a = app(); a.setHome(home({ on: true, targets: {} })); a.setMe('ana');
  const w = a.thisWeek(), nx = (() => { const d = new Date(w + 'T12:00'); d.setDate(d.getDate() + 7); return local(d); })();
  press(a, 'points-target', nx, { q: '1' });
  press(a, 'points-target', w, { q: '-1' });
  for (let i = 0; i < 6; i++) press(a, 'points-target', w, { q: '-1' });
  assert.equal(a.targetFor(w), 3);
  assert.equal(a.targetFor(nx), 11);
  const notes = [1, 2, 3, 4].map(i => a.pointsNote(a.credit('task', { id: 'tk_' + i, title: 'T' }, 'once')));
  assert.deepEqual(notes, [' · +1 point, 1 of 3 this week', ' · +1 point, 2 of 3 this week', ' · +1 point, 3 of 3 this week. You reached the target together', ' · +1 point, 4 of 3 this week']);
  assert.match(text(a.viewChores()), /4 of 3 points You reached this week’s target/);
});

test('with scoring off, existing jobs keep their schedule and nothing is counted or shown', () => {
  const a = app(); a.setHome(home(null)); a.setMe('ana');
  const r = job({ effort: '', next: day(3), history: [{ d: '2026-12-01', by: 'ben' }], lastDone: '2026-12-01', lastBy: 'ben', who: ['ben'] });
  a.R.set(r.id, r);
  const v = text(a.viewChores());
  assert.match(v, /Wipe sink Up to date · next .* · last .* by Ben · Taken by Ben · Effort not set/);
  assert.match(v, /Turn on points/);
  assert.doesNotMatch(v, /of 10 points|What counted/);
  a.routineDone(r.id);
  const after = a.R.get(r.id);
  assert.deepEqual(plain(after.history.map(h => h.by)), ['ben', 'ana']);
  assert.equal(after.effort, '');
  assert.equal([...a.R.values()].some(x => x.type === 'award'), false);
  // turning points on later does not count what was done before
  press(a, 'points-on', '1');
  assert.equal(a.weekPoints(a.thisWeek()), 0);
  // and turning them off hides the meter but keeps what was earned
  a.credit('task', { id: 'tk_1', title: 'T' }, 'once');
  press(a, 'points-on', '0');
  assert.doesNotMatch(text(a.viewChores()), /of 10 points/);
  assert.equal(a.awardsIn(a.thisWeek()).length, 1);
});

test('the chores address opens House on its Chores tab', () => {
  const r = load(['core.js', 'editor.js', 'views1.js', 'sheets.js', 'actions.js'], ['route', 'U', 'navOn'], "function render() {} const RESET_STEPS = ['Done']; location.hash = '#chores';");
  r.route();
  assert.deepEqual([r.U.view, r.U.houseTab, r.navOn('chores'), r.navOn('house')], ['house', 'chores', true, true]);
});

test('status keeps a word and a mark without colour, and motion follows the device setting', () => {
  const a = app(); a.setHome(home(null));
  for (const [next, word] of [[day(-2), 'Overdue'], [day(1), 'Due soon'], [day(20), 'Up to date']]) {
    const html = a.choreCard(job({ next }));
    assert.match(html, new RegExp(`<span class="cst st-\\w+"><svg[^>]*>.*?</svg>${word}</span>`));
  }
  const css = fs.readFileSync(path.join(__dirname, '../app/app.css'), 'utf8');
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{\*,\*::before,\*::after\{animation:none!important;transition:none!important\}\}/);
});

test('on a phone, More leads to Chores and its room view', () => {
  const r = load(['core.js', 'editor.js', 'views1.js', 'views2.js', 'notes.js', 'sheets.js', 'actions.js'], ['viewMore'], 'function viewSearch() { return ""; } window.scrollTo = () => {};');
  const html = r.viewMore();
  assert.match(html, /data-v="chores"[^>]*>[\s\S]*Chores/);
  assert.match(html, /data-v="atlas"/);
  assert.match(html, /data-v="pages"/);
  assert.match(html, /data-v="family"[\s\S]*summary-icon/);
  assert.doesNotMatch(html, /data-v="tasks"/);
  assert.doesNotMatch(html, /Projects and trips|Goals and habits|Notes and folders|Due work and check-ins/);
});
