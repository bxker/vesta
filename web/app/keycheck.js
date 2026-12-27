// Can this device open what encrypted notifications will need? The account key kept in this
// browser (keys.js), and each household key sealed with it. The service worker runs this for
// the test notification, so it is checked where real notifications are handled, with the app
// closed too. Needs keys.js. Says which step failed, never anything about the keys themselves.
'use strict';
const KeyCheck = (() => {
  const me = () => fetch('/api/auth/me', { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  async function steps(d) {
    let user;
    try { user = await d.me(); } catch (e) { return 'couldn’t reach Vesta'; }
    if (!user || !user.signedIn) return 'not signed in';
    const key = await d.kept(user.account).catch(() => null);
    if (!key) return 'no key kept on this device';
    if (!user.households || !user.households.length) return 'no household on this account';
    for (const h of user.households) {
      try { await Keys.openHousehold(key, h.key); } catch (e) { return 'the kept key doesn’t open a household key'; }
    }
    return '';
  }
  // A notification has to be shown whatever happens, so the check gives up after a while.
  async function run(o = {}) {
    const d = { me, kept: Keys.kept, ms: 8000, ...o };
    let timer;
    const late = new Promise(ok => { timer = setTimeout(() => ok('took too long'), d.ms); });
    const why = await Promise.race([steps(d), late]).catch(() => 'something went wrong');
    clearTimeout(timer);
    return why ? { ok: false, text: 'Not ready for encrypted notifications: ' + why + '.' } : { ok: true, text: 'Ready for encrypted notifications.' };
  }
  // A notice prepared on a device (notices.js), opened here. null if it can't be. Needs vault.js.
  async function openNotice(ref, o = {}) {
    const d = { me, kept: Keys.kept, ms: 8000, ...o };
    let timer;
    const late = new Promise(ok => { timer = setTimeout(() => ok(null), d.ms); });
    const m = await Promise.race([opening(ref, d), late]);
    clearTimeout(timer);
    return m;
  }
  async function opening(ref, d) {
    try {
      const user = await d.me(), key = user && user.signedIn && await d.kept(user.account);
      const h = key && (user.households || []).find(x => x.id === ref.h);
      if (!h) return null;
      const v = await Vault.open(await Keys.openHousehold(key, h.key), ref.h, ref.v);
      return await v.openNotice(ref.id, ref.text);
    } catch (e) { return null; }
  }
  return { run, openNotice };
})();
