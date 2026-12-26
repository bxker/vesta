# Security

Please report security problems privately, not in an issue: on GitHub, open the
[Security tab](https://github.com/bxker/vesta/security) and choose **Report a vulnerability**. Say
what an attacker could do, and how to see it happen. Leave out real household data.

Only the latest release gets fixes.

## What to expect today

- New households are **end-to-end encrypted** (see [docs/encryption.md](docs/encryption.md),
  including what that won't protect against). Households made before are **not encrypted yet**: whoever
  runs the server, or gets hold of its files or backups, can read them.
- The code has had no outside review. Run it on a private network, not on the open internet.
- The server trusts its own machine and anyone who can read its log while it has no accounts (the
  log shows the setup code).
