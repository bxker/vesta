'use strict';
// The weather on Today's picture: off until turned on, asked by the device itself, location
// rounded and kept on the device.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const load = require('./load');

function app() {
 const a = load(['core.js', 'editor.js', 'views1.js', 'sheets.js', 'actions.js'],
  ['WEATHER', 'viewToday', '__set: (k, v) => { globalThis[k] = v; }', '__get: k => globalThis[k]'], 'function render() {}');
 a.setHome({ name: 'Our home', people: [{ id: 'ana', name: 'Ana', c: 1 }] });
 a.setMe('ana');
 return a;
}
// A fetch that answers like Open-Meteo, and remembers what it was asked.
function fakeFetch(a, { code = 61, place = { latitude: 53.80081, longitude: -1.54913, name: 'Leeds', admin1: 'England', country: 'United Kingdom' } } = {}) {
 const asked = [];
 a.__set('fetch', async (url, opts) => {
  asked.push({ url, opts });
  const body = url.startsWith('https://geocoding-api.open-meteo.com/')
   ? { results: place ? [place] : [] }
   : { utc_offset_seconds: 0, current: { weather_code: code, is_day: 1 }, daily: { sunrise: [Date.UTC(2026, 11, 27, 8, 20) / 1000], sunset: [Date.UTC(2026, 11, 27, 15, 55) / 1000] } };
  return { ok: true, json: async () => body };
 });
 return asked;
}
const settle = () => new Promise(r => setImmediate(r));

test('Open-Meteo\'s weather codes come down to the kinds the picture draws', () => {
 const { WEATHER: W } = app();
 const want = { 0: 'clear', 1: 'clear', 2: 'cloudy', 3: 'overcast', 45: 'fog', 48: 'fog', 51: 'rain', 61: 'rain', 65: 'rain', 80: 'rain', 71: 'snow', 77: 'snow', 85: 'snow', 95: 'storm', 99: 'storm' };
 for (const [code, kind] of Object.entries(want)) assert.equal(W.kind(+code), kind, code);
 assert.equal(W.kind(null), '');
 assert.equal(W.kind(undefined), '');
});

test('dawn and dusk are the 45 minutes around sunrise and sunset; with no sun times, the clock decides', () => {
 const { WEATHER: W } = app();
 const rise = Date.UTC(2026, 11, 27, 8, 20), set = Date.UTC(2026, 11, 27, 15, 55), sun = { rise, set }, min = 60e3;
 assert.equal(W.phase(rise - 30 * min, sun), 'dawn');
 assert.equal(W.phase(rise + 2 * 3600e3, sun), 'day');
 assert.equal(W.phase(set + 40 * min, sun), 'dusk');
 assert.equal(W.phase(set + 3 * 3600e3, sun), 'night');
 assert.equal(W.phase(rise - 3 * 3600e3, sun), 'night');
 const at = h => new Date(2026, 11, 27, h, 0).getTime();
 assert.equal(W.phase(at(6), null), 'dawn');
 assert.equal(W.phase(at(12), null), 'day');
 assert.equal(W.phase(at(19), null), 'dusk');
 assert.equal(W.phase(at(23), null), 'night');
 // yesterday's sun times don't decide today
 assert.equal(W.phase(at(12) + 2 * 86400e3, sun), 'day');
});

test('sunrise and sunset come as exact moments, so a clock change can\'t shift them', () => {
 const { WEATHER: W } = app();
 assert.match(W.forecastUrl(1, 2), /&timeformat=unixtime$/);
 const rise = Date.UTC(2026, 2, 29, 5, 45), set = Date.UTC(2026, 2, 29, 18, 30); // a clock-change day
 const w = W.parse({ current: { weather_code: 3, is_day: 0 }, daily: { sunrise: [rise / 1000], sunset: [set / 1000] } });
 assert.equal(w.code, 3);
 assert.equal(w.sun.rise, rise);
 assert.equal(w.sun.set, set);
 assert.equal(w.sun.isDay, false);
});

test('where the sun doesn\'t rise or set today, is_day says whether it\'s day or night', () => {
 const { WEATHER: W } = app();
 const midnight = Date.UTC(2026, 5, 21) , noon = midnight + 12 * 3600e3;
 assert.equal(W.phase(noon, { rise: midnight, set: midnight, isDay: true }), 'day');
 assert.equal(W.phase(noon, { rise: midnight, set: midnight, isDay: false }), 'night');
});

test('off, Today keeps its picture and asks nobody for anything', async () => {
 const a = app(), asked = fakeFetch(a);
 assert.match(a.viewToday(), /<img class="landscape" src="cottage.png" alt="">/);
 await a.WEATHER.refresh(true);
 assert.equal(asked.length, 0);
});

test('a town turns it on: Open-Meteo is asked with the location rounded to about 1 km, and it stays on the device', async () => {
 const a = app(), asked = fakeFetch(a), before = JSON.stringify(a.R ? [...a.R.values()] : []);
 await a.WEATHER.town('Leeds');
 await settle();
 assert.equal(asked.length, 2);
 assert.ok(asked[0].url.startsWith('https://geocoding-api.open-meteo.com/v1/search?name=Leeds&'));
 const f = new URL(asked[1].url);
 assert.equal(f.origin + f.pathname, 'https://api.open-meteo.com/v1/forecast');
 assert.equal(f.searchParams.get('latitude'), '53.8');
 assert.equal(f.searchParams.get('longitude'), '-1.55');
 // nothing that says who's asking: no cookies, no referrer
 for (const { opts } of asked) { assert.equal(opts.credentials, 'omit'); assert.equal(opts.referrerPolicy, 'no-referrer'); }
 const kept = JSON.parse(a.__get('localStorage').getItem('vesta.weather'));
 assert.equal(kept.lat, 53.8); assert.equal(kept.lon, -1.55); assert.equal(kept.place, 'Leeds, England, United Kingdom');
 assert.equal(kept.now.code, 61);
 // the household's data doesn't change
 assert.equal(JSON.stringify(a.R ? [...a.R.values()] : []), before);
 assert.match(a.WEATHER.picture(Date.UTC(2026, 11, 27, 12)), /src="cottage-land.png"/);
 assert.match(a.WEATHER.picture(Date.UTC(2026, 11, 27, 12)), /class="landscape weather t-day w-rain"/);
 assert.match(a.WEATHER.picture(Date.UTC(2026, 11, 27, 22)), /t-night w-rain/);
});

test('it asks again at most every 30 minutes, and keeps the last weather when asking fails', async () => {
 const a = app(), asked = fakeFetch(a, { code: 0 });
 await a.WEATHER.town('Leeds'); await settle();
 const n = asked.length;
 await a.WEATHER.refresh();
 assert.equal(asked.length, n);
 a.WEATHER.state.at = Date.now() - 31 * 60e3;
 a.__set('fetch', async () => { throw new Error('offline'); });
 await a.WEATHER.refresh();
 assert.equal(a.WEATHER.state.now.code, 0);
 assert.match(a.WEATHER.html(), /Couldn’t get the weather just now/);
});

test('a town that isn\'t found leaves it off and says so', async () => {
 const a = app(); fakeFetch(a, { place: null });
 await a.WEATHER.town('Nowhereville');
 assert.equal(a.WEATHER.state.on, undefined);
 assert.match(a.WEATHER.html(), /Couldn’t find Nowhereville/);
});

test('location is asked for only when someone taps Use my location, coarsely, and rounded before use', async () => {
 const a = app(), asked = fakeFetch(a), calls = [];
 a.__set('navigator', { geolocation: { getCurrentPosition: (ok, bad, opts) => { calls.push(opts); ok({ coords: { latitude: 51.507351, longitude: -0.127758 } }); } } });
 a.viewToday(); a.WEATHER.html();
 assert.equal(calls.length, 0);
 a.WEATHER.here(); await settle();
 assert.equal(calls.length, 1);
 assert.equal(calls[0].enableHighAccuracy, false);
 assert.equal(a.WEATHER.state.lat, 51.51); assert.equal(a.WEATHER.state.lon, -0.13);
 assert.ok(asked.some(x => x.url.includes('latitude=51.51&longitude=-0.13')));
});

test('a refused location says what to do, and Turn off forgets everything', async () => {
 const a = app(); fakeFetch(a);
 a.__set('navigator', { geolocation: { getCurrentPosition: (ok, bad) => bad({ code: 1 }) } });
 a.WEATHER.here();
 assert.match(a.WEATHER.html(), /can’t use your location.*type a town/);
 await a.WEATHER.town('Leeds'); await settle();
 assert.equal(a.WEATHER.state.on, true);
 a.WEATHER.off();
 assert.equal(a.__get('localStorage').getItem('vesta.weather'), '{}');
 assert.match(a.viewToday(), /src="cottage.png"/);
});

test('the settings section credits Open-Meteo and says where the location stays', () => {
 const html = app().WEATHER.html();
 assert.match(html, /Weather by Open-Meteo/);
 assert.match(html, /your location stays on this device/);
 assert.match(html, /data-weather="here"/);
 assert.match(html, /data-weather-form/);
});

test('the picture without its sky is clear where the sky was, and the sky rules cover each time and kind', () => {
 const png = fs.readFileSync(path.join(__dirname, '../app/cottage-land.png'));
 assert.ok(png[25] === 6 || (png[25] === 3 && png.includes(Buffer.from('tRNS'))));
 const css = fs.readFileSync(path.join(__dirname, '../app/app.css'), 'utf8');
 for (const t of ['dawn', 'dusk', 'night']) assert.match(css, new RegExp(`\\.landscape\\.weather\\.t-${t}\\{`));
 for (const w of ['cloudy', 'rain', 'storm', 'snow', 'fog']) assert.match(css, new RegExp(`\\.landscape\\.weather\\.w-${w}\\{`));
 assert.match(css, /\.landscape\.weather\{border-radius:14px;background:var\(--orb\),var\(--wx\),var\(--sky\)/);
});

// A fetch that waits until the test lets it answer.
function slowFetch(a) {
 const waiting = [];
 a.__set('fetch', (url) => new Promise(res => waiting.push(() => res({ ok: true, json: async () => url.includes('geocoding')
  ? { results: [{ latitude: 53.8, longitude: -1.55, name: 'Leeds' }] }
  : { current: { weather_code: 71, is_day: 1 }, daily: { sunrise: [1], sunset: [2] } } }))));
 return waiting;
}

test('Turn off holds while a town lookup is still on its way', async () => {
 const a = app(), waiting = slowFetch(a);
 const p = a.WEATHER.town('Leeds');
 a.WEATHER.off();
 waiting.shift()(); await p; await settle();
 assert.equal(a.WEATHER.state.on, undefined);
 assert.equal(a.__get('localStorage').getItem('vesta.weather'), '{}');
 assert.equal(waiting.length, 0); // no forecast was asked for
});

test('Turn off holds while the forecast is still on its way', async () => {
 const a = app(); fakeFetch(a);
 await a.WEATHER.town('Leeds'); await settle();
 a.WEATHER.state.at = Date.now() - 31 * 60e3;
 const waiting = slowFetch(a);
 const p = a.WEATHER.refresh();
 a.WEATHER.off();
 waiting.shift()(); await p; await settle();
 assert.equal(a.__get('localStorage').getItem('vesta.weather'), '{}');
 assert.match(a.viewToday(), /src="cottage.png"/);
});

test('Turn off holds when the location answers late', async () => {
 const a = app(), asked = fakeFetch(a); let answer;
 a.__set('navigator', { geolocation: { getCurrentPosition: ok => { answer = ok; } } });
 a.WEATHER.here();
 a.WEATHER.off();
 answer({ coords: { latitude: 51.5, longitude: -0.12 } }); await settle();
 assert.equal(a.WEATHER.state.on, undefined);
 assert.equal(asked.length, 0);
});

test('after a failed check it waits 5 minutes, however often Today is drawn', async () => {
 const a = app(); fakeFetch(a);
 await a.WEATHER.town('Leeds'); await settle();
 a.WEATHER.state.at = Date.now() - 31 * 60e3;
 let tries = 0;
 a.__set('fetch', async () => { tries++; throw new Error('offline'); });
 for (let i = 0; i < 20; i++) await a.WEATHER.refresh();
 assert.equal(tries, 1);
});

test('signing out forgets the weather setting with the rest of this device\'s Vesta data', () => {
 const auth = fs.readFileSync(path.join(__dirname, '../app/auth.js'), 'utf8');
 assert.match(auth, /for \(const k of \[[^\]]*'vesta\.weather'[^\]]*\]\) store\.set\(k, null\)/);
});
