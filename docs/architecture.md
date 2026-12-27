# How Vesta is built

One Go program serves everything: the app's files, the data, live updates and notifications. It has
no dependencies beyond the standard library and keeps its data in JSON files, not a database. The
app in the browser is plain JavaScript with no build step.

```
cmd/vesta            settings, start and stop
internal/
  account           accounts, sessions, households, members, invites, and the rules for each
  backup            nightly archives, and restoring them
  b64               base64url, the way keys and tokens are written
  household         opens each household's data
  oidc              signing in through an OpenID Connect provider
  push              notifications: keys, encryption (RFC 8291), sending, and reminders
                    prepared on devices, checked against the server's own
  reminder          what is due when (web/app/notices.js is the same, for devices)
  server            every route, and who may call it
  statefile         a value in memory that saves itself to a file, whole
  store             one household's documents, and live updates
  testkit           a whole server on a temporary folder, for tests
web/app             the app in the browser, built into the program
web/test            tests for the encryption and the prepared reminders in the browser
web/icon.svg        the icon, which the PNG files in web/app are drawn from
```

`server` uses all the others; `account`, `store` and `reminder` know nothing about HTTP. Nothing
may import `server` except `cmd/vesta` and `testkit`.

## A request

1. `server` checks the `Host` name (against DNS rebinding) and, for writes, the `X-Vesta`
   header, which another site's page can't send.
2. The cookie leads to a session, and the household in the path to a membership. Without both there
   is no data. Live updates check again before every message.
3. A document is written to the `store`, which tells every open browser and saves the file within
   moments. `db.json` is replaced in one step, so a crash leaves the old or the new one.

## Keys

`account` stores keys only in sealed (encrypted) form. They are made and opened in the browser, in
`web/app/keys.js`:

```
password or recovery code -> account key -> household key -> (next) the data
```

[encryption.md](encryption.md) has the design for encrypting the data, and how far it is.

## Signing in with a provider

`oidc` does the authorization code flow with PKCE and checks the ID token; `server/provider.go` sends
the browser there and takes it back; `account/provider.go` decides which account an identity opens.
What belongs to one try (state, nonce, PKCE verifier) stays in the browser in a sealed cookie for
ten minutes, so the server keeps nothing for tries nobody finishes. That cookie is `SameSite=Lax`,
because the way back starts at another site. The session's own cookie stays `Strict`.

## The browser

`keys.js` makes and opens keys, and `vault.js` is the encrypted form of the data (not used yet). `auth.js` signs in and then loads the rest. `claude-shim.js` is the
data layer (`claude.use('db')` and so on; the name is from the Claude artifact Vesta began as),
`core.js` the state, `views*.js`, `notes.js`, `search.js` and `sheets.js` what is shown, `actions.js` what a tap does, and
`account.js` the account part of the settings. Notes keep their own styles in `notes.css`.

`argon2.umd.min.js` is the one outside piece, unchanged from
[hash-wasm](https://github.com/Daninet/hash-wasm) 4.13.0 (MIT), since browsers have no Argon2id.

## The weather on Today

Off until someone turns it on in Family & settings, for that device only. The device itself asks
[Open-Meteo](https://open-meteo.com/) for the forecast (and, for a typed town, its place search),
so Vesta's server never sees a location or the weather. The location is rounded to two decimals,
about 1 km, and only that is kept, with the last answer, in the device's `localStorage`
(`vesta.weather`); signing out clears it. Requests send no cookies and no referrer, but like any
cross-origin request they carry an `Origin` header: Open-Meteo sees the device's IP address and the
Vesta address it's served from. The server's Content-Security-Policy allows only these two
Open-Meteo addresses besides itself. The code is `WEATHER` in `views1.js`.

## Old names

Vesta was first called Eavesfold, then Pino. Two old names stay in the code on purpose:

- `pino/v1` in how keys are derived and sealed. Changing it would make every existing password,
  recovery code and key useless.
- `@eavesfold` in calendar UIDs. Changing it would duplicate events in calendars that have them.
