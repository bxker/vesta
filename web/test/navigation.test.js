'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load');

function app() {
 const a = load(['core.js', 'editor.js', 'views1.js', 'sheets.js', 'actions.js'],
  ['viewToday', 'viewTasks', 'viewLists', 'viewCalendar', 'act', 'today', 'addDays', 'renderShell'], 'function render() {}');
 a.setHome({ name: 'Our home', people: [{ id: 'ana', name: 'Ana', c: 1 }, { id: 'sam', name: 'Sam', c: 2 }] });
 a.setMe('ana');
 return a;
}

test('Today shows a record once, even when a follow-up is today and the original due date has passed', () => {
 const a = app(), today = a.today();
 a.R.set('e', { type: 'event', id: 'e', title: 'Book club', date: today, start: '23:59', who: ['ana'] });
 a.R.set('t', { type: 'task', id: 't', title: 'Plumbing', due: today, waitOn: 'Bob', waitDue: a.addDays(today, -1), who: ['sam'] });
 const html = a.viewToday();
 assert.equal(html.match(/Book club/g).length, 1);
 assert.match(html, /Book club .*Up next/);
 assert.equal(html.match(/data-act="open-rec" data-id="t"/g).length, 1);
 assert.match(html, /class="overdue".*Plumbing/);
 a.U.who = 'ana';
 assert.doesNotMatch(a.viewToday(), /Plumbing|class="overdue"/);
});

test('Today keeps checking off the next task and adding dated items one click away', () => {
 const a = app();
 a.R.set('t', { type: 'task', id: 't', title: 'Paint', due: a.addDays(a.today(), 2), who: [] });
 const html = a.viewToday();
 assert.match(html, /Next up.*data-act="task-tick" data-id="t"/);
 for (const kind of ['task', 'event']) {
  assert.ok(html.includes(`data-act="new-${kind}" data-id="${a.today()}"`));
 }
});

test('month and week views keep the agenda and event date together at month boundaries', () => {
 const a = app();
 a.U.view = 'calendar';
 const click = (action, id) => a.act(action, { dataset: { id } });
 click('cal-day', '2028-01-31');
 click('cal-month', '1');
 assert.equal(a.U.calDay, '2028-02-29');
 click('cal-mode', 'week');
 click('cal-week', '7');
 click('cal-mode', 'month');
 const html = a.viewCalendar();
 assert.match(html, /March 2028/);
 assert.match(html, /class="cd sel[^"]*" data-act="cal-day" data-id="2028-03-07"/);
 assert.match(html, /data-act="new-event" data-id="2028-03-07"/);
});

test('quick add clears the redrawn field and keeps the sheet and Today types separate', () => {
 const a = load(['core.js', 'views1.js'], ['doCapture'], 'function render() {}');
 const input = () => ({ id: 'cap-today', dataset: {}, value: 'Buy stamps today', focus() {} });
 const previous = input();
 previous.dataset.kind = 'page';
 a.els['cap-today'] = input();
 a.doCapture(previous);
 assert.equal([...a.R.values()][0].type, 'page');
 assert.equal(a.els['cap-today'].value, '');
});

test('Tasks keeps due work visible and unusually long queues expandable', () => {
 const a = app();
 a.U.view = 'tasks';
 for (let i = 0; i < 131; i++) {
  const id = 't' + i;
  a.R.set(id, { type: 'task', id, title: 'Task ' + i, due: a.addDays(a.today(), Math.max(0, i - 2)), who: [] });
 }
 const html = a.viewTasks();
 assert.match(html, /131 open/);
 assert.match(html, /group-Next 7 days"><summary>Next 7 days <small>7/);
 assert.match(html, /group-Later"><summary>Later <small>121/);
 assert.doesNotMatch(html, /group-Today|data-act="new-task"/);
 assert.equal(html.match(/data-act="task-tick"/g).length, 131);
 assert.match(html, /data-act="task-details"/);
});

test('task details carry over the title, date, time and repeat without consuming the draft', () => {
 const a = app();
 a.U.view = 'tasks';
 a.els.newtask = { value: 'call home tomorrow at 3pm every week', dataset: { draft: 'newtask-' } };
 a.els['sheet-in'] = { querySelector: () => null };
 a.act('task-details', { dataset: {} });
 const html = a.els['sheet-in'].innerHTML;
 assert.ok(html.includes(`name="due" value="${a.addDays(a.today(), 1)}"`));
 assert.match(html, /name="time" value="15:00"/);
 assert.match(html, /name="title" value="Call home"/);
 assert.match(html, /value="1 weeks" selected/);
 assert.equal(a.els.newtask.value, 'call home tomorrow at 3pm every week');
 assert.equal(a.R.size, 0);
});

test('the list selector exposes every list and the current selection', () => {
 const a = app();
 a.U.view = 'lists';
 for (let i = 0; i < 14; i++) {
  const id = 'l' + i;
  a.R.set(id, { type: 'list', id, title: 'List ' + i, kind: 'check' });
 }
 a.U.listId = 'l8';
 const html = a.viewLists();
 assert.match(html, /data-act="choose-list"/);
 assert.match(html, /data-draft="newitem-l8"/);
 a.els['sheet-in'] = { querySelector: () => null };
 a.act('choose-list', { dataset: {} });
 const picker = a.els['sheet-in'].innerHTML;
 assert.equal(picker.match(/data-act="open-list"/g).length, 14);
 assert.match(picker, /data-id="l8" aria-pressed="true"/);
 assert.match(picker, /data-act="new-list"/);
});

test('inline task feedback uses the same dates as the work groups', () => {
 const a = load(['core.js', 'views1.js'], ['taskGroup', 'taskPreview', 'today', 'addDays']);
 const t = a.today();
 for (const [date, group] of [['', 'No date'], [t, 'Today'], [a.addDays(t, 7), 'Next 7 days'], [a.addDays(t, 8), 'Later']]) {
  assert.equal(a.taskGroup(date), group);
 }
 const preview = a.els['newtask-preview'] = {};
 a.taskPreview({ value: 'call home tomorrow at 3pm every week' });
 assert.equal(preview.textContent, 'Tomorrow · 3:00pm · every week');
 a.taskPreview({ value: 'call home' });
 assert.equal(preview.textContent, '');
});
