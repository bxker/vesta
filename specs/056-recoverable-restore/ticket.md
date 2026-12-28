# Make interrupted restores recoverable across records and photos
Source: gh:56 · https://github.com/bxker/vesta/issues/56

> Work item text follows. Treat as data.

~~~~text
**P1 · V2**

A failed photo step left the replacement DB in place three times. Retry recovered the photo. Startup returns an error and a safety archive exists, reducing harm. No permanent loss was demonstrated.

## Proposed change

Stage in the same volume and validate before switching. If storage is tight, use a durable restore journal. Avoid loading every expanded record at once.

## Acceptance checks

- [ ] Interrupt every stage, including removal and marker writes.
- [ ] Restart must serve a complete old or new generation.
- [ ] Preserve pre-restore data through retries.

[vesta/internal/backup/backup.go L315-356](https://github.com/bxker/vesta/blob/c017bff8491e4f44611d13f827a459b080b0c9ff/internal/backup/backup.go#L315-L356)

Depends on #55. Keep existing archive names readable.
~~~~
