# Vesta

A shared household organizer you host yourself: calendar, tasks, lists, house jobs, bills,
projects, trips, meals, goals and notes, with live updates and phone notifications.

Everyone has an account and signs in with an email and password. A household has its own
people and data; you can belong to several and switch between them. People join with a
one-time invite link.

> **Data is not end-to-end encrypted yet.** Whoever runs the server can read it. The keys for
> that already exist (see Accounts), and encrypting the data itself is the next step. Until
> then, and until the encryption has had an outside review, run Vesta on a private network such
> as a tailnet, not on the open internet.

## Run it

```sh
docker run -p 8080:8080 -v vesta-data:/data -e TZ=Europe/London ghcr.io/bxker/vesta:<version>
```

| Variable | What it does |
| --- | --- |
| `VESTA_HOSTS` | Host names to answer to, comma-separated. IP addresses, `localhost` and `<name>.<tailnet>.ts.net` always work. |
| `TZ` | Time zone for reminders and the 8am summary, as a name such as `Europe/London`: devices read it to prepare reminders |
| `VESTA_BACKUP_DIR` | Where to write nightly backups, such as `/backups` (off when not set) |
| `VESTA_RESTORE` | A backup to put back at the next start (see Backups) |
| `VESTA_PUSH_SUBJECT` | Contact URL sent to push services |
| `VESTA_OIDC_…` | Another way to sign in (see Sign in with a provider) |

Then open it and enter the setup code from the log (`docker logs`). That makes the first
account, which owns the first household. If the folder already had data from before Vesta had
accounts, that data becomes the first household.

Vesta needs https, except on `http://localhost`: browsers only allow the encryption it uses on
secure addresses. Tailscale's HTTPS or any reverse proxy with a certificate will do.

All data is in `/data`. Back that folder up, and never commit any of it:

- `accounts.json`: accounts, households, invites, sessions and sealed keys
- `db.json`, `assets/`: the first household's documents and photos
- `households/<id>/`: the same for each other household
- `vapid.json`, `push.json`: notification keys and devices, and reminders prepared on devices (sealed)

Phone notifications need https. On iPhone, add the app to the Home Screen and turn them on
from there, in Family & settings.

## Swipe shortcuts

Swipe left on a task, event, list item, chore, bill, meal, goal, project or trip
to reveal **Edit** and **Delete**. Swipe back or tap the row to dismiss.
A swipe alone never deletes anything. Use **Undo** to restore a deleted record.
You can also tap to open a record as usual, or focus a row button and press
Shift+F10 for the shortcuts and Escape to dismiss them.

## Travel atlas

**Projects → Map** shows trips the day after you get back. For a day trip, the departure
date is enough. Tap a group to zoom in, or a single destination to see its visits.
Trips without a matching city stay in the list.

In a trip, choose **Choose on map** or **Adjust pin**. Search for a city, tap to drop a
pin, or drag it into place. With a keyboard, focus the map, pan with the arrow keys
and press Enter. Choose **Use pin**, then **Save**. A custom pin stays put when you
rename the destination. Remove it to use city matching again. Country and US state
counts use city matches only.

Vesta serves the map and city search locally. The optional **Street map** asks before
requesting OpenStreetMap tiles. If you accept, the tile server receives your IP address,
the Vesta site origin and the area you view until you close that picker. Vesta sends
no trip details or search terms to the tile server.

## Backups

With `VESTA_BACKUP_DIR` set, Vesta writes `vesta-<date>.tar.gz` there every night at 3:00, and one
more the first time a new version starts (`vesta-<date>-before-<version>.tar.gz`). They hold
everything but the photos, which are copied once to `photos/`. Vesta gives the archive its final
name only after reading it back and copying the photos. If a nightly photo copy fails, Vesta
keeps the previous backups and retries in 10 minutes. After a successful backup, Vesta deletes
archives older than 30 days. Family & settings shows the last successful nightly backup.

Use another volume than the one with the data, and copy it to another machine as well: a backup on
the same disk goes when the disk does. Backups hold the notification keys and all the data, so keep
them private.

To restore, set `VESTA_RESTORE` to the part of the name after `vesta-` and start Vesta:

```sh
VESTA_RESTORE=2027-01-04                  # vesta-2027-01-04.tar.gz
VESTA_RESTORE=2027-01-04-before-1.3.0     # the data as the version before 1.3.0 left it
```

Leave room on the data volume for the expanded JSON files and missing photos, and on the
backup volume for a safety copy of the data being replaced (`…-before-restore-<time>`).
Vesta adds a suffix if the name is taken. A restore runs once, so restarting with the same
setting preserves later edits. Remove the setting afterwards. If the requested backup is
missing, Vesta stops and lists the available backups in its log.

If installation is interrupted, Vesta finishes it before opening household data, even if you
removed the restore or backup settings. If startup stops, preserve both volumes including
hidden directories, fix any space or permission problem and restart the same version.
**Do not downgrade or delete `.vesta-restore-pending` while recovery is pending.** If staged
files are damaged, keep the instance offline and restore a known good copy into a fresh
data directory.

## Accounts

- **There is no password reset by email.** Each account gets a recovery code when it is made.
  Someone who loses both the password and the code needs a new account and a new invite; the
  household's data is not affected. So give a household two owners when you can.
- The password never reaches the server. The browser stretches it with Argon2id and derives two
  values: a proof, which is sent and stored hashed, and a key, which stays in the browser and
  opens the account key. The account key opens the key of each household. The recovery code works
  the same way.
- An invite link works once, for 7 days. Its secret is in the part after `#`, which browsers don't
  send to servers. Any member can invite; only an owner can remove people or make owners.
- Signing a device out, changing the password (which signs out every other device) and removing a
  member take effect at once, live updates and notifications included.
- Repeated wrong passwords and codes are slowed down, for each account.
- Emails are only names to sign in with. Vesta sends no mail and doesn't check them.

## Sign in with a provider

If you already have single sign-on for your other apps, such as Dex or Keycloak, Vesta can use it
too. It works with any OpenID Connect provider:

| Variable | What it does |
| --- | --- |
| `VESTA_OIDC_ISSUER` | The provider's address, exactly as it calls itself; https |
| `VESTA_OIDC_CLIENT_ID`, `VESTA_OIDC_CLIENT_SECRET` | From registering Vesta there |
| `VESTA_OIDC_NAME` | The button's text: "Sign in with …" (`single sign-on` when not set) |

Register `https://<vesta's address>/api/auth/provider/callback` as the redirect address. Vesta's
server must be able to reach the provider as well, not only the browser.

- **Everyone links it themselves,** in Family & settings, with their password. A matching email
  opens nothing, so signing up at the provider doesn't let anyone in. New people still need an
  invite.
- **The Vesta password is still needed once on each new device.** The provider says who you are, but
  can't open your keys.
- **The password keeps working,** so a provider that is down or gone locks nobody out.
- Until the data is encrypted, whoever controls the provider can read the households of the accounts
  linked to it, even without the password. Use one you run or trust.

## Work on it

`make run` starts Vesta on `http://localhost:8080`, and `make test` tests it. See
[CONTRIBUTING.md](CONTRIBUTING.md) for how to help, [how Vesta is built](docs/architecture.md) for
what is where, and [SECURITY.md](SECURITY.md) for reporting a security problem.

## Updating from Pino

Vesta was called Pino before 2.0. To update:

1. Change the image to `ghcr.io/bxker/vesta:<version>`, and rename each `PINO_…` setting to
   `VESTA_…`. Vesta doesn't start while an old name is set.
2. Keep the same volumes. The data needs no changes, and backups named `pino-…` can still be
   restored and are deleted after 30 days like any other.
3. Everyone signs in again, once on each device.

## Releases

Versions follow [semantic versioning](https://semver.org), worked out from the commits merged to
`main` since the last release. Each release is a `v<version>` tag, a GitHub release and the image
`ghcr.io/bxker/vesta:<version>`. The image build writes the version into the app's page and its
stylesheet's address, so a Home Screen app still showing an older release is offered a reload
once it's updated, and reloads in the background when nothing would be lost.

| Commit or pull request title | Release |
| --- | --- |
| `feat!: …`, or a `BREAKING CHANGE: …` line in the body | major: people must do something when updating |
| `feat: …` | minor |
| `fix: …`, `perf: …`, `refactor: …`, `revert: …`, `build: …`, `chore(deps): …` | patch |
| `docs: …`, `ci: …`, `test: …`, `style: …`, `chore: …` | none |

Pull requests fail if a commit or the title has none of these, and show what they would release.

Versions up to 1.0.6 came before this. Their last number was the workflow's run number, so it says
nothing about the size of a change, there are gaps, and they have no tag or GitHub release:

| Version | What it brought |
| --- | --- |
| 1.0.2 | The app in its own repo and image |
| 1.0.4 | The server rewritten in Go ([#1](https://github.com/bxker/vesta/pull/1)) |
| 1.0.6 | Accounts, households and invites ([#2](https://github.com/bxker/vesta/pull/2)) |

Later versions are on the [releases page](https://github.com/bxker/vesta/releases).

## Roadmap

1. This repo and image, with the app unchanged (done)
2. A Go server that does what the first Node server did (done)
3. Accounts, households, invites and recovery codes (done)
4. End-to-end encryption, including reminders the server can deliver but not read, and
   SQLite for storage
5. Key rotation when someone leaves, offline use, then more features

An outside review of the encryption comes before anyone should rely on it on the open internet.

## License

Vesta is free software under the [GNU Affero General Public License](LICENSE), version 3 or later
(AGPL-3.0-or-later). You may use, change and share it. If you change it and let others use your
version, also over a network, you have to offer them its source under the same license.

`web/app/argon2.umd.min.js` is from hash-wasm, under the
[MIT license](web/app/hash-wasm.LICENSE.txt).
