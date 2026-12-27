'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load');

function app() {
 const a = load(['core.js', 'editor.js', 'views1.js', 'views2.js', 'notes.js', 'sheets.js', 'actions.js'],
  ['NAV', 'route', 'go', 'navOn', 'act', 'today', 'addDays', 'itemsOn', 'viewHouse', 'viewTasks',
   'viewToday', 'viewGoals', 'viewProjects', 'viewPages', 'viewReset', 'itemsOf', 'shopWeek', 'startOfWeek'],
  'function viewSearch() { return ""; } window.scrollTo = () => {};');
 a.setHome({ name: 'Our home', people: [{ id: 'ana', name: 'Ana', c: 1 }, { id: 'ben', name: 'Ben', c: 2 }] });
 a.setMe('ana');
 a.setLoaded();
 a.add = (type, id, title, fields) => a.R.set(id, { type, id, title, who: [], ...fields });
 a.click = (action, id) => a.act(action, { dataset: { id } });
 return a;
}

test('Home keeps the room link and makes the same job actionable in every view', () => {
 const a = app(), day = a.today();
 assert.equal(a.NAV.flatMap(([, links]) => links).length, 10);
 a.add('routine', 'sink', 'Clean sink', { area: 'Kitchen', effort: 'small', next: day, every: 1, unit: 'weeks' });
 for (const v of ['house', 'chores', 'house-time']) {
  a.go(v); a.route();
  assert.ok(a.navOn('house'));
  assert.match(a.viewHouse(), /data-act="routine-done" data-id="sink"/);
 }
 assert.match(a.viewTasks(), /data-act="routine-done" data-id="sink"/);
 a.click('routine-done', 'sink');
 assert.equal(a.R.get('sink').next, a.addDays(day, 7));
 assert.equal(a.itemsOn(day).length, 0);
 assert.doesNotMatch(a.viewToday(), /Clean sink/);
 a.undo();
 assert.equal(a.itemsOn(day)[0].r.id, 'sink');
 assert.equal(a.R.size, 1);
});

test('Tasks uses the original goal, billing and habit actions and respects people', () => {
 const a = app(), day = a.today();
 a.add('goal', 'target', 'Plant trees', { due: day, who: ['ben'] });
 a.add('goal', 'habit', 'Read books', { cadence: 'Daily', status: 'In progress', log: {}, who: ['ana'] });
 a.add('bill', 'bill', 'Gas bill', { amount: 1055, due: day, who: ['ana'] });
 assert.match(a.viewTasks(), /Plant trees/);
 assert.doesNotMatch(a.viewGoals(), /Read books/);
 a.U.gview = 'habits';
 assert.doesNotMatch(a.viewGoals(), /Plant trees/);
 a.click('habit', 'habit');
 assert.match(a.viewGoals(), /Undo check-in: Read books/);
 assert.doesNotMatch(a.viewTasks(), /Read books/);
 a.undo();
 assert.match(a.viewTasks(), /Check in: Read books/);
 a.click('habit', 'habit');
 a.click('bill-paid', 'bill');
 assert.equal(a.R.get('bill').history[0].amt, 1055);
 assert.doesNotMatch(a.viewToday(), /Gas bill/);
 a.U.who = 'ana';
 assert.doesNotMatch(a.viewTasks(), /Plant trees/);
 a.U.who = 'all';
 a.click('goal-done', 'target');
 assert.equal(a.R.get('target').status, 'Done');
 assert.doesNotMatch(a.viewTasks(), /Plant trees|Gas bill/);
 a.undo();
 assert.match(a.viewTasks(), /Plant trees/);
});

test('Weekly review covers everyone even when Today is filtered', () => {
 const a = app();
 a.U.who = 'ana';
 a.add('goal', 'g', 'Paint fence', { who: ['ben'], due: a.addDays(a.today(), -1) });
 a.add('event', 'e', 'Play football', { who: ['ben'], date: a.addDays(a.today(), 1) });
 assert.doesNotMatch(a.viewToday(), /Paint fence/);
 assert.match(a.viewReset(), /Paint fence/);
 a.U.resetStep = 1;
 assert.match(a.viewReset(), /Play football/);
 assert.equal(a.U.who, 'ana');
});

test('A saved trip has project tools, the same itinerary, and a single packing list', () => {
 const a = app();
 a.add('trip', 'lake', 'Lake trip', { budget: 25000, expenses: [{ label: 'Deposit', amt: 5000 }] });
 a.add('event', 'tour', 'Bike tour', { date: a.today(), links: ['lake'] });
 a.add('task', 'room', 'Book room', { project: 'lake' });
 a.add('pack', 'hat', 'Sun hat', { trip: 'lake' });
 a.add('task', 'other', 'Mow lawn');
 a.go('trips', 'lake'); a.route();
 assert.ok(a.navOn('projects'));
 const html = a.viewProjects();
 for (const title of ['Bike tour', 'Book room', 'Sun hat', 'Budget', 'Notes & photos']) assert.ok(html.includes(title));
 a.U.planPanel = 'money';
 assert.match(a.viewProjects(), /Deposit/);
 a.U.view = 'tasks'; a.U.taskProject = 'lake';
 assert.match(a.viewTasks(), /Book room/);
 assert.doesNotMatch(a.viewTasks(), /Mow lawn/);
 a.click('pack-tick', 'hat');
 assert.doesNotMatch(a.viewTasks(), /Sun hat/);
 a.undo();
 assert.match(a.viewTasks(), /Sun hat/);
});

test('Attached notes share owner IDs and tags, with no extra page records', () => {
 const a = app();
 a.add('page', 'p', 'Ideas', { body: 'Bake bread' });
 a.add('trip', 'tr', 'Camping', { notes: 'Find a tent #summer' });
 a.add('project', 'pj', 'Kitchen', { notes: 'Buy shelves' });
 assert.match(a.viewPages(), /Bake bread/);
 a.U.pfolder = 'attached';
 assert.doesNotMatch(a.viewPages(), /Bake bread|1970/);
 assert.match(a.viewPages(), /Buy shelves/);
 a.U.ptag = 'summer';
 assert.match(a.viewPages(), /data-act="context-note" data-id="tr"/);
 assert.doesNotMatch(a.viewPages(), /Buy shelves/);
 assert.equal(a.R.size, 3);
});

test('Meal planning adds missing ingredients once to the chosen list, preserving plain lists', () => {
 const a = app(), base = a.startOfWeek(a.today());
 a.add('list', 'plain', 'Ideas', { kind: 'plain' });
 a.add('list', 'old', 'Groceries');
 a.add('list', 'shop', 'Weekend', { kind: 'grocery' });
 a.add('item', 'milk', 'Milk', { list: 'shop' });
 a.add('meal', 'dinner', 'Pancakes', { date: base, ingredients: 'milk, Eggs\nFlour\nEggs' });
 a.add('meal', 'next', 'Salad', { date: a.addDays(base, 7), ingredients: 'Lettuce' });
 a.U.shoppingId = 'shop';
 a.shopWeek(base);
 assert.equal(a.itemsOf('shop').length, 3);
 assert.equal(a.itemsOf('old').length + a.itemsOf('plain').length, 0);
 a.click('item-tick', 'milk');
 a.shopWeek(base);
 assert.equal(a.itemsOf('shop').length, 3);
 assert.equal(a.R.get('dinner').shopped, true);
 assert.ok(!a.R.get('next').shopped);
});
