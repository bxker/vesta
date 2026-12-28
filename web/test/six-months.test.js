'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const load = require('./load');
const app = () => load(['core.js', 'editor.js', 'views1.js', 'sheets.js', 'actions.js'],
  ['eventOn', 'billPaid', 'billNext', 'viewMoney', 'parseCapture', 'buildIcs', 'parseIcs', 'card'],
  'function render() {}');
const event = { type: 'event', id: 'ev1', title: 'Dentist', date: '2027-08-31', repeat: 'semiannual', who: [] };
const bill = { type: 'bill', id: 'bl1', title: 'Insurance', amount: 60000, due: '2027-08-31', repeat: 'semiannual', who: [] };

test('six-month calendar dates stay anchored across years, leap days and an inclusive end date', () => {
  const a = app(), e = { ...event, until: '2029-02-28' };
  for (const day of ['2027-08-31', '2028-02-29', '2028-08-31', '2029-02-28']) assert.ok(a.eventOn(e, day), day);
  for (const day of ['2027-02-28', '2027-11-30', '2028-02-28', '2028-03-01', '2028-08-29', '2029-08-31']) assert.ok(!a.eventOn(e, day), day);
  assert.ok(a.eventOn({ ...event, date: '2027-02-14' }, '2027-08-14'));
  assert.match(a.card({ k: 'event', r: event }), /every 6 months/i);
  const capture = a.parseCapture('Dentist at 3pm every 6 months');
  assert.equal(capture.kind, 'event');
  assert.equal(capture.repeat, event.repeat);
});

test('six-month bills contribute one sixth per month and payment advances from the original due day', () => {
  const a = app();
  a.R.set(bill.id, bill);
  assert.match(a.viewMoney(), /about \$100 a month/);
  assert.match(a.viewMoney(), /every 6 months/i);
  assert.equal(a.billNext('2027-09-15', bill.repeat), '2028-03-15');
  for (const due of ['2028-02-29', '2028-08-31', '2029-02-28', '2029-08-31']) {
    a.billPaid(bill.id);
    assert.equal(a.R.get(bill.id).due, due);
  }
  a.undo();
  assert.equal(a.R.get(bill.id).due, '2029-02-28');
  assert.equal(a.R.get(bill.id).history.length, 3);
  a.billPaid(bill.id);
  assert.equal(a.R.get(bill.id).due, '2029-08-31');
});

test('calendar exchange preserves six-month events, end dates and bill reminders', () => {
  const a = app();
  a.R.set(event.id, { ...event, until: '2029-08-31' });
  a.R.set(bill.id, { ...bill, due: '2027-06-12' });
  const ics = a.buildIcs({ bills: true });
  assert.match(ics, /RRULE:FREQ=MONTHLY;INTERVAL=6;BYMONTHDAY=31,-1;BYSETPOS=1;UNTIL=20290831/);
  assert.match(ics, /RRULE:FREQ=MONTHLY;INTERVAL=6\r\n/);
  const [dentist, insurance] = a.parseIcs(ics);
  assert.equal(dentist.repeat, event.repeat);
  assert.equal(dentist.until, '2029-08-31');
  assert.equal(insurance.repeat, bill.repeat);
});

test('existing frequencies and one-time bills retain their schedules', () => {
  const a = app();
  for (const [repeat, due] of Object.entries({
    weekly: '2027-02-07', biweekly: '2027-02-14', monthly: '2027-02-28',
    quarterly: '2027-04-30', yearly: '2028-01-31', '': ''
  })) assert.equal(a.billNext('2027-01-31', repeat), due, repeat);
  assert.equal(a.eventOn({ ...event, repeat: 'monthly' }, '2028-02-29'), false);
});
