// Signing in, setting up, joining and recovering. The app itself loads only after this
// knows who you are and which household to open; the rest of it finds that in VESTA.
'use strict';
const VESTA = { me: null, key: null, households: [], household: null, person: '' };
(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} } };

  /* ---------- talking to the server ---------- */
  // Errors carry a message meant for people, and .code.
  VESTA.api = async (path, body) => {
    let r, j = {};
    try { r = await fetch('/api/' + path, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Vesta': '1' }, body: JSON.stringify(body) }); }
    catch (e) { throw Object.assign(new Error('Can’t reach Vesta. Check your connection and try again.'), { code: 'offline' }); }
    try { j = await r.json(); } catch (e) {}
    if (!r.ok) throw Object.assign(new Error(j.message || 'Something went wrong (' + r.status + '). Try again.'), { code: j.code || 'unavailable', status: r.status });
    return j;
  };
  VESTA.home = (route, body) => VESTA.api('h/' + VESTA.household.id + '/' + route, body);

  /* ---------- screens ---------- */
  let invite = null;   // { id, secret, proof, opened }
  let provider = '', came = ''; // the sign-in provider's name, and what came of going there
  const CAME = {
    not_linked: 'That sign-in isn’t linked to a Vesta account yet. Sign in with your password, then link it in Family & settings.',
    taken: 'That sign-in is already linked to another Vesta account.', too_many: 'Your account has the most sign-ins it can have. Remove one first.',
    sign_in: 'You were signed out in the meantime. Sign in and link it again.', cancelled: 'Sign-in was cancelled.', expired: 'That took too long. Try again.', failed: 'That sign-in didn’t work. Try again, or use your password.'
  };
  // The way back from the provider ends here with a page load, so nothing is lost by leaving.
  VESTA.toProvider = async (route, body) => { location.assign((await VESTA.api(route, body)).url); await new Promise(r => setTimeout(r, 8000)); };
  function screen(title, html, on = {}) {
    document.body.classList.add('signin');
    $('app').innerHTML = `<div class="gate"><img src="icon-180.png" alt="" width="64" height="64"><h1 id="screen-title" tabindex="-1">${title}</h1>${html}<p class="err" id="gate-err" role="alert"></p></div>`;
    for (const [id, f] of Object.entries(on)) {
      const el = $(id); if (!el) continue;
      el.addEventListener(el.tagName === 'FORM' ? 'submit' : 'click', async e => {
        e.preventDefault();
        const btn = el.tagName === 'FORM' ? el.querySelector('[type=submit]') : el; if (btn.disabled) return;
        const label = btn.textContent; btn.disabled = true; if (btn.dataset.busy) btn.textContent = btn.dataset.busy; $('gate-err').textContent = '';
        await new Promise(r => setTimeout(r, 30)); // let the button change before the password work starts
        try { await f(el.tagName === 'FORM' ? Object.fromEntries(new FormData(el)) : null); }
        catch (x) { console.warn(x); const er = $('gate-err'); if (er) { er.textContent = x.message || 'Something went wrong. Try again.'; er.scrollIntoView({ block: 'nearest' }); } }
        if (document.contains(btn)) { btn.disabled = false; btn.textContent = label; }
      });
    }
    $('screen-title').focus({ preventScroll: true }); scrollTo(0, 0);
  }
  const email = v => `<label class="field"><span>Email</span><input type="email" name="email" value="${esc(v || '')}" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>`;
  const newPw = label => `<label class="field"><span>${label}</span><input type="password" name="password" autocomplete="new-password" minlength="12" maxlength="200" required></label><p class="note">At least 12 characters. Letting your phone suggest one is best.</p>`;
  const submit = (label, busy) => `<button type="submit" class="btn primary wide" data-busy="${busy}">${label}</button>`;
  const strong = p => { if (p.length < 12) throw new Error('Use at least 12 characters for the password.'); return p; };

  function signIn(was) {
    screen('Sign in', `<form id="f">${email(was)}<label class="field"><span>Password</span><input type="password" name="password" autocomplete="current-password" required></label>${submit('Sign in', 'Signing in…')}</form>
${provider && !invite ? `<button type="button" class="btn wide" id="other" data-busy="Opening…">Sign in with ${esc(provider)}</button>` : ''}
<button type="button" class="linkish" id="lost">Forgot your password?</button><p class="note">New here? Ask someone in the household to send you an invite link.</p>`, {
      f: async v => {
        const k = await Keys.fromPassword(v.password, await VESTA.api('auth/params', { email: v.email }));
        await VESTA.api('auth/login', { email: v.email, auth: k.auth });
        const me = await VESTA.api('auth/me');
        await Keys.keep(me.account, await Keys.aes(await Keys.accountRaw(k, me.key, 'password')));
        await boot();
      },
      other: () => VESTA.toProvider('auth/provider', {}),
      lost: () => recover(($('f').email || {}).value)
    });
    if (CAME[came]) $('gate-err').textContent = CAME[came];
    came = '';
  }

  // Signed in, but this browser no longer has the key (some clear it after a while).
  function unlock(me) {
    screen(came ? 'Unlock Vesta' : 'Welcome back', `<p class="lede">${came ? 'You’re signed in. Your Vesta password opens your household on this device. You only need it once here.' : 'Enter your password to open Vesta on this device again.'}</p><form id="f">${email(me.email).replace('<input', '<input readonly')}<label class="field"><span>Password</span><input type="password" name="password" autocomplete="current-password" required></label>${submit('Open', 'Opening…')}</form><button type="button" class="linkish" id="lost">Forgot your password?</button><button type="button" class="linkish" id="out">Sign out</button>`, {
      f: async v => {
        const k = await Keys.fromPassword(v.password, me.kdf); let raw;
        try { raw = await Keys.accountRaw(k, me.key, 'password'); } catch (e) { throw new Error('That password isn’t right.'); }
        VESTA.key = await Keys.aes(raw); await Keys.keep(me.account, VESTA.key); await boot();
      },
      lost: () => recover(me.email, () => unlock(me)),
      out: () => VESTA.signOut()
    });
  }

  function recover(was, back = () => signIn(was)) {
    screen('Use your recovery code', `<p class="lede">It’s the long code you saved when you made your account. You’ll set a new password, and your other devices will be signed out.</p><form id="f">${email(was)}<label class="field"><span>Recovery code</span><input type="text" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" required></label>${newPw('New password')}${submit('Set new password', 'Setting…')}</form>
<button type="button" class="linkish" id="back">Back</button><p class="note">Lost the code too? If someone else is in your household, they can invite you again with a new account. Nothing in the household is lost.</p>`, {
      f: async v => {
        strong(v.password);
        const c = await Keys.readCode(v.code); if (!c) throw new Error('That code has a typing mistake. It’s seven groups of four letters and numbers.');
        const { key } = await VESTA.api('auth/recover', { email: v.email, auth: c.auth });
        const raw = await Keys.accountRaw(c, key, 'recovery');
        await VESTA.api('auth/reset', { email: v.email, auth: c.auth, password: await Keys.newPassword(v.password, raw) });
        const me = await VESTA.api('auth/me'); await Keys.keep(me.account, await Keys.aes(raw)); await boot();
      },
      back
    });
  }

  function setup(hasData) {
    screen('Set up Vesta', `<p class="lede">${hasData ? 'Make your account. Everything already in Vesta stays, and becomes your household.' : 'Make the first account and your household.'}</p><form id="f" autocomplete="on">
<label class="field"><span>Setup code</span><input type="text" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD-1234" required></label><p class="note">It’s in the server’s log, on the line that says “setup code”.</p>
${email()}${newPw('Password')}${hasData ? '' : names()}${submit('Create account', 'Creating…')}</form>`, {
      f: async v => {
        strong(v.password);
        const a = await Keys.newAccount(v.email, v.password);
        // Encrypted, unless there is data here already: the server keeps that readable for now.
        await VESTA.api('auth/setup', { code: v.code, ...a.body, household: { ...await Keys.newHousehold(a.key, v.home || 'Our home'), encrypted: true } });
        const me = await VESTA.api('auth/me'); await Keys.keep(me.account, a.key);
        if (!hasData) await firstPerson(me.households[0].id, v);
        else if (store.get('vesta.me')) await VESTA.api('h/' + me.households[0].id + '/claim', { person: store.get('vesta.me') }).catch(() => {}); // who this device said it was before accounts
        saveCode(a.code);
      }
    });
  }
  const names = () => `<label class="field"><span>Household name</span><input type="text" name="home" value="Our home" maxlength="40" required></label><label class="field"><span>Your first name</span><input type="text" name="person" autocomplete="given-name" maxlength="24" required></label>`;
  // A new household starts with just the person who made it.
  async function firstPerson(hid, v) {
    const settings = { name: v.home, people: [{ id: 'p1', name: v.person, c: 2 }] }, H = { 'Content-Type': 'application/json', 'X-Vesta': '1' };
    const me = await VESTA.api('auth/me'), h = me.households.find(x => x.id === hid);
    let r;
    if (h && h.encrypted) {
      const key = VESTA.key || await Keys.kept(me.account), vault = await Vault.open(await Keys.openHousehold(key, h.key), hid, 1);
      const s = await vault.seal('home/settings', 1, settings);
      r = await fetch('/api/h/' + hid + '/sealed?name=' + s.name, { method: 'PUT', headers: H, body: JSON.stringify({ version: 1, text: s.text }) });
    } else r = await fetch('/api/h/' + hid + '/doc?path=home/settings', { method: 'PUT', headers: H, body: JSON.stringify(settings) });
    if (!r.ok) throw new Error('Couldn’t save the household’s name.');
    await VESTA.api('h/' + hid + '/claim', { person: 'p1' });
  }

  function saveCode(code) {
    screen('Save your recovery code', `<p class="lede">If you forget your password, this is the only way back into your account. Nobody can reset it for you.</p><div class="code" id="code">${esc(code)}</div>
<div class="btns"><button type="button" class="btn" id="copy">Copy</button></div><p class="note">Keep it in your password manager, or on paper somewhere safe. Vesta won’t show it again, but you can make a new one in Family & settings.</p>
<button type="button" class="btn primary wide" id="ok">I’ve saved it</button>${ios && !installed() ? '<p class="note">Next, tap <b>Share</b>, then <b>Add to Home Screen</b>. Open Vesta from the new icon and sign in there once.</p>' : ''}`, {
      copy: async () => { await navigator.clipboard.writeText(code); setTimeout(() => { $('copy').textContent = 'Copied'; }, 0); },
      ok: () => boot()
    });
  }

  async function openInvite(me) {
    try { invite.proof = await Keys.inviteProof(invite.secret); invite.opened = await VESTA.api('auth/invite', { id: invite.id, auth: invite.proof.auth }); invite.raw = await Keys.openInvite(invite.proof, invite.opened.key); }
    catch (e) {
      if (e.code === 'offline') return offline(e);
      invite = null;
      return screen('That invite doesn’t work', `<p class="lede">${e.code === 'not_found' ? esc(e.message) : 'The link looks incomplete. Ask for it again.'}</p><button type="button" class="btn primary wide" id="on">Continue to Vesta</button>`, { on: () => boot() });
    }
    const name = esc(await Keys.openLabel(invite.raw, invite.opened.label).catch(() => 'the household'));
    if (invite.opened.member) { store.set('vesta.household', invite.opened.household); invite = null; return boot(); }
    const use = async (accountKey, account) => {
      const j = await VESTA.api('auth/join', { id: invite.id, auth: invite.proof.auth, key: await Keys.sealHousehold(accountKey, invite.raw), account });
      VESTA.pick(j.household); invite = null;
    };
    if (me) {
      return screen('Join ' + name, `<p class="lede">You’ll join as ${esc(me.email)}, and can switch between your households in Family & settings.</p><button type="button" class="btn primary wide" id="on" data-busy="Joining…">Join</button><button type="button" class="linkish" id="no">Not now</button>`, {
        on: async () => { await use(VESTA.key); await boot(); }, no: () => { invite = null; return boot(); }
      });
    }
    screen('Join ' + name, `<p class="lede">You’ve been invited. Make an account to join.</p><form id="f">${email()}${newPw('Password')}${submit('Create account and join', 'Joining…')}</form><button type="button" class="linkish" id="have">I already have an account</button>`, {
      f: async v => {
        strong(v.password);
        const a = await Keys.newAccount(v.email, v.password); await use(a.key, a.body);
        const me = await VESTA.api('auth/me'); await Keys.keep(me.account, a.key); saveCode(a.code);
      },
      have: () => signIn() // boot comes back to the invite afterwards
    });
  }

  function noHousehold(me) {
    screen('No household yet', `<p class="lede">${esc(me.email)} isn’t in a household. Open an invite link, or start a new one.</p><form id="f">${names()}${submit('Start a household', 'Starting…')}</form><button type="button" class="linkish" id="out">Sign out</button>`, {
      f: async v => { await VESTA.startHousehold(v); await boot(); }, out: () => VESTA.signOut()
    });
  }
  const offline = e => screen('Can’t reach Vesta', `<p class="lede">${esc(e.message)}</p><button type="button" class="btn primary wide" id="again">Try again</button>`, { again: () => boot() });

  /* ---------- used by the app too ---------- */
  VESTA.startHousehold = async v => {
    const { household } = await VESTA.api('auth/household', { ...await Keys.newHousehold(VESTA.key, v.home), encrypted: true });
    await firstPerson(household, v); VESTA.pick(household);
  };
  // View choices (which person, which list) belong to one household.
  VESTA.pick = id => { store.set('vesta.household', id); store.set('vesta.ui', null); };
  VESTA.readInvite = text => { const m = /join=([\w-]{6,40})\.([\w-]{43})/.exec(text || ''); return m && { id: m[1], secret: m[2] }; };
  VESTA.signOut = async () => {
    try { if (window.VESTA_PUSH) await VESTA_PUSH.drop(); } catch (e) {}
    try { await VESTA.api('auth/logout', {}); } catch (e) { if (e.status !== 401) throw e; }
    await Keys.forget();
    for (const k of ['vesta.household', 'vesta.ui', 'vesta.me', 'vesta.local']) store.set(k, null);
    location.replace('/');
  };

  /* ---------- start ---------- */
  async function boot() {
    let me; try { me = await VESTA.api('auth/me'); } catch (e) { return offline(e); }
    provider = me.provider || '';
    if (!me.signedIn) return me.setup ? setup(me.data) : invite ? openInvite(null) : signIn();
    VESTA.me = me; VESTA.key = VESTA.key || await Keys.kept(me.account);
    if (!VESTA.key) return unlock(me);
    if (!me.public) Keys.newKeyPair(VESTA.key).then(p => VESTA.api('auth/key-pair', p)).catch(e => console.warn('key pair', e)); // accounts from before 1.4; tried again next time
    if (invite) return openInvite(me);
    VESTA.households = [];
    for (const h of me.households) {
      try { const raw = await Keys.openHousehold(VESTA.key, h.key); VESTA.households.push({ ...h, name: await Keys.openLabel(raw, h.label).catch(() => 'Household') }); }
      catch (e) { console.warn('household key', e); }
    }
    if (me.households.length && !VESTA.households.length) { VESTA.key = null; await Keys.forget(); return unlock(me); }
    if (!VESTA.households.length) return noHousehold(me);
    const asked = new URLSearchParams(location.search).get('h'), last = store.get('vesta.household');
    if (asked) history.replaceState(null, '', '/' + location.hash);
    const by = id => VESTA.households.find(h => h.id === id);
    VESTA.notice = came === 'linked' ? 'Linked. You can sign in that way now.' : CAME[came] || ''; came = '';
    VESTA.household = by(asked) || by(last) || VESTA.households[0]; VESTA.person = VESTA.household.person;
    if (VESTA.household.id !== last) VESTA.pick(VESTA.household.id);
    open();
  }
  function open() {
    document.body.classList.remove('signin'); $('app').innerHTML = '<p style="padding:40px 0;color:#777">Opening your home…</p>';
    for (const f of ['claude-shim', 'push-client', 'core', 'editor', 'views1', 'atlas', 'atlasmap', 'views2', 'notes', 'search', 'sheets', 'actions', 'swipe', 'account', 'notices', 'prepared']) { const s = document.createElement('script'); s.src = f + '.js'; s.async = false; document.body.append(s); }
  }

  if (!window.isSecureContext || !crypto.subtle) {
    return screen('Open the secure address', `<p class="lede">Vesta needs https to keep your account safe. Open it at <b>https://</b><i>name</i>.<i>your-tailnet</i><b>.ts.net</b>, with Tailscale on.</p>`);
  }
  const back = /^#provider=([\w-]+)$/.exec(location.hash); if (back) { came = back[1]; history.replaceState(null, '', '/' + (came === 'linked' ? '#family' : '')); }
  invite = VESTA.readInvite(location.hash);
  if (/join=/.test(location.hash)) { invite = invite || { id: '', secret: '' }; history.replaceState(null, '', '/'); }
  addEventListener('hashchange', () => { if (/join=/.test(location.hash)) location.reload(); });
  boot().catch(e => offline(e));
})();
