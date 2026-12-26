# End-to-end encryption

The aim: the server stores, syncs and sends reminders, but can't read any of it. Every household
has its own key, made and used only on its members' devices.

**Status:** new households are encrypted: the server keeps their documents and photos sealed, and
sends the reminders their devices prepared. Households from before stay readable until they are
moved, which isn't built yet. In those, devices prepare sealed reminders too, and the server
checks them against its own. [SECURITY.md](../SECURITY.md) says what to expect today.

## An encrypted household

Family & settings says when a household is encrypted. Every household made from now on is, and so is
the first one on a new server. On a server that already has data, that first household stays
readable.

- **Documents** are sealed in the browser (`claude-shim.js`, the app's whole data layer) and kept
  as `sealed/<name>` with a version. Each write must be the next version of that document, so an
  old copy can't be put back; when two devices write at once, the later one is written after the
  other, and wins, as before. A deleted document is a sealed empty one, so a delete can't be undone
  by the server either. The server refuses readable documents for the household.
- **Photos** are sealed before upload, under an id the device picks, and opened for display.
- **Reminders** are the ones its devices prepared (below). If a device can't open one, it shows
  that there is a reminder, and nothing else.
- **Changes by others** are worded by the device that made them, the way the server words them for
  a readable household, and sent sealed after a minute.
- A document or photo that doesn't open (damaged, or moved to another name) is left out.

## What the server will and won't see

| Hidden | Still visible |
| --- | --- |
| Everything typed: titles, notes, amounts, dates, tags | Each account's email, and which accounts share a household |
| What kind of thing an item is, and who it's assigned to | How many items there are, their rough size, when each changes and which account did it |
| Photos | How many photos there are, and their rough size |
| People's names, the household's name, the activity log | Devices, IP addresses and sign-in times |
| What a notification says | When it goes out, and to whom |

## Keys

| Key | Made from | Opens |
| --- | --- | --- |
| Password key | the password, through Argon2id (64 MiB, 3 passes) | the account key |
| Recovery key | a 28-character code (130 random bits and a check) | the account key |
| Account key | 256 random bits | that person's copy of each household key, and their private key |
| Household key | 256 random bits | that household's data |
| Invite key | 256 random bits in the link, after the `#`, which browsers don't send | one household key |
| Key pair | ECDH on P-256, one per account | household keys handed over by another member |

The password and recovery keys are split with HKDF: one half is sent as proof and stored hashed,
the other never leaves the device.

**Handing over a household key** mixes two ECDH results, one with a one-time key and one with the
sender's own key, through HKDF. The household, the key's version and all three public keys are part
of it. That proves who sent it only if the receiver already trusts the sender's public key. The
server passes public keys along, so members need to check them another way before this is used: they
will also be kept inside the encrypted data, and members can compare a short code.

## The format

Everything is AES-256-GCM with a random 96-bit nonce: nonce, ciphertext, tag. Text is base64url.
Each use has its own key, derived from the household key with HKDF-SHA256 (32 zero bytes as salt,
`pino/v1/household/<use>` as info), and its own associated data:

| Use | Associated data after `pino/v1/` |
| --- | --- |
| `items` | `item/[household, key version, name, item version]` |
| `photos` | `photo/[household, key version, photo id]` |
| `notices` | `notice/[household, key version, notice name]` |
| `names` | none: the first 16 bytes of HMAC-SHA256 of the item's path, or of `notice:` and a reminder's key |

The list is compact JSON. Items hold `{"path": …, "data": …}`, so a device can tell that a name
matches its path. Before sealing, content gets a 4-byte length and is filled with zeros: to 256
bytes, or beyond that to the next Padmé size
(from "Reducing Metadata Leakage from Encrypted Files", PoPETs 2019), which adds at most about 12%.

A change to this format needs a new version. `web/test/keys.test.js` holds an item sealed with
today's, which must always open.

## Reminders

Each device that opens Vesta works out what falls due in the next 60 days (`web/app/notices.js`,
the same rules as `internal/reminder`, checked against the same cases in
`internal/reminder/testdata/due.json`) and sends the server a sealed notice for each: when it goes
out, to whom (people in the household's list, or a device that is no one's) and how urgent, and
the title and text sealed. Every change replaces the whole set, and so does the first visit each
day. Times are read in the server's time zone (`TZ`), which is the household's. The last notice, a
week before they run out, asks everyone to open Vesta. Family & settings says how far they reach.

In an encrypted household these are the only reminders. In a readable one the server still sends
its own, and checks each moment against the devices': the same time, to the same people. Family &
settings shows the count and the last few that differed.

## Checking a device

Encrypted notifications will be opened on the device, by the service worker, with the account key
this browser keeps. The test notification (Family & settings, Notifications) checks that now: it
adds whether the service worker could open every household key, whether Vesta was open when it
arrived, and whether it could open the next reminder prepared for that device, which comes with it. **Test with Vesta closed** waits about 20 seconds, so the app can be closed first, which
is how real notifications arrive.

## Still to build

1. Existing households: full backup, encrypt, download and compare, switch, and a way back for a
   while.
2. A new household key when someone leaves, the code members compare, and a page that shows who can
   read what.
3. An outside review.

## What it won't protect against

- **A changed app.** The server also delivers the code. Whoever controls it, this repository or the
  image could change the app to steal passwords.
- **Weak passwords.** Whoever has the server's files can keep guessing.
- **An unlocked phone,** or anything a member copied before leaving.
- **A server that holds data back.** A device notices an item going back to an older version than it
  has seen; a new device can't.
- **Losing everything.** If all members lose their passwords, codes and signed-in devices, the data
  can't be recovered.
