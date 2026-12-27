// Prepares this household's reminders on this device, about 60 days ahead, and sends them to
// the server sealed (notices.js), whenever they change and at least once a day. In an encrypted
// household they are the only reminders. In a readable one the server still sends its own, and
// checks these against them. Self-hosted only.
'use strict';
(() => {
  const H = VESTA.household, BASE = '/api/h/' + H.id + '/notices', DAY = 86400000, AHEAD = 60;
  const S = { status: null, failed: false };
  let last = '', vault = null, busy = false;

  const read = () => fetch(BASE, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => { if (j) S.status = j; return j; }, () => null);
  const redraw = () => { try { if (U.view === 'family') render(); } catch (e) { } };
  // Only once this device has everything: preparing from half the items would replace the rest.
  const ready = () => typeof mode !== 'undefined' && mode === 'shared' && loaded && homeLoaded && homeSaved && !stale;

  async function run() {
    if (busy || document.hidden || !ready()) return;
    busy = true;
    try {
      const st = S.status || await read();
      if (!st || !st.zone) return;
      const from = Math.floor(Date.now() / DAY) * DAY, until = from + AHEAD * DAY;
      const people = (HOME.people || []).map(p => p.id).filter(Boolean);
      const planned = Notices.plan(Notices.byId([...R.values()]), people, st.zone, from, until);
      const now = st.zone + '|' + from + '|' + JSON.stringify(planned);
      if (now === last) return;
      vault = vault || await Vault.open(await Keys.openHousehold(VESTA.key, H.key), H.id, 1);
      const notices = await Notices.seal(vault, planned);
      const r = await fetch(BASE, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Vesta': '1' }, body: JSON.stringify({ from, until, notices }) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      last = now; S.failed = false;
      await read(); redraw();
    } catch (e) { console.warn('prepared reminders', e); if (!S.failed) { S.failed = true; redraw(); } }
    finally { busy = false; }
  }

  function html() {
    const s = S.status;
    if (!s) return '';
    const when = ms => new Date(ms).toLocaleString(undefined, { timeZone: s.zone || undefined, month: 'short', day: 'numeric' });
    const at = ms => new Date(ms).toLocaleString(undefined, { timeZone: s.zone || undefined, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const who = id => id === '' ? 'a device that’s no one’s' : esc((HOME.people.find(p => p.id === id) || { name: 'someone who left' }).name);
    let t;
    if (!s.zone) t = 'This server’s time zone isn’t set, so devices can’t prepare reminders yet.';
    else if (!s.until) t = S.failed ? 'This device couldn’t prepare reminders. It tries again in a minute.' : 'Preparing reminders on this device…';
    else t = `Your devices ${H.encrypted ? '' : 'also '}prepare reminders, sealed so the server can’t read them. They’re ready until ${when(s.until - 1)}: open Vesta on any device before then to keep them coming.` + (S.failed ? ' This device couldn’t update them just now.' : '');
    if (H.encrypted) t = 'This household is encrypted: the server keeps everything sealed, and can’t read it. ' + t;
    let c = '';
    if (s.compare && !H.encrypted) {
      const x = s.compare, off = x.serverOnly + x.phoneOnly;
      c = `<p class="note">The server still sends its own, and checks these against them. Since ${when(x.since)}: ${x.same} the same, ${off} different.</p>`;
      if (x.recent.length) c += `<ul class="note">${x.recent.slice(-3).reverse().map(d => `<li>${at(d.at)}, for ${who(d.person)}: only ${d.only === 'server' ? 'the server’s' : 'the devices’'}</li>`).join('')}</ul>`;
    }
    return `<h2>Prepared reminders</h2><p class="note" style="margin-top:0">${t}</p>${c}`;
  }

  window.VESTA_NOTICES = { html, run, state: S };
  setInterval(run, 30000);
  setTimeout(run, 3000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { read().then(redraw); run(); } });
})();
