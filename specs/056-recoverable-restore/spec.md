# Spec: Recover interrupted Vesta restores

Ticket: gh:56 · Size: standard · Status: approved

## Problem
A failed photo copy can leave replacement records on disk before a restore finishes.
A subsequent start can skip recovery if the operator clears the settings. Retrying can
also back up an intermediate state as if it were the original household.

## Goals
- Start with a complete original or restored household and preserve a usable way back.
- Keep peak memory independent of the total expanded archive payload.

## Non-goals
- Change the backup format, decrypt household content, or repair missing historical photos.
- Guarantee survival of physical media loss or redesign general write durability (#59).

## Acceptance criteria
- **AC1**: Given corrupt input, an unavailable photo destination, insufficient staging space or a failed safety backup, when preparation fails, then original records and photos remain usable and no new success is recorded.
- **AC2**: Given interruption during preparation, replacement, removal, photo copying, marker writes or cleanup, when Vesta restarts, then only a complete original or restored generation may be served. If recovery cannot finish, startup stops with actionable guidance before opening household data.
- **AC3**: Given repeated interruptions, even within one second, when retrying or changing or clearing the requested label or backup directory, then unfinished work is resolved before new work, and the original safety backup remains restorable throughout recovery.
- **AC4**: Given a successful restore followed by new edits, when restarting with the same label, then the edits survive. Clearing the label after recovery allows an intentional repeat.
- **AC5**: Given Vesta or legacy Pino archives, when restoring, then supported account, household, push and photo bytes survive, including opaque encrypted content. Obsolete records disappear and unrelated files and immutable photos remain intact.
- **AC6**: Given many large records, when restoring, then expanded payloads are processed without retaining the entire archive in memory. Verify with disposable fixtures.

## Success measures
| Measure | Baseline | Target | Source | Check |
|---|---|---|---|---|
| Failed photo preparations leaving replacement records in three trials | 3 of 3 (#56) | = 0 of 3 trials | manual: repeat the synthetic blocked-photo regression on the released revision | 7 days after deploy |

## Constraints
Single-process startup, Go standard library, existing mounted data and backup volumes.
Use disposable fixtures only. Legacy archives have no complete per-generation photo inventory.

## Requirement changes
### Area: backups
#### ADDED: Restore recovery
After interruption Vesta SHALL recover a complete generation before serving, or refuse startup if recovery cannot finish. (AC1, AC2, AC3)
#### ADDED: Restore safety and repeatability
Recovery SHALL preserve pre-restore data, honor completed restores and support deliberate repeats. (AC3, AC4)
#### ADDED: Restore compatibility and memory
Vesta SHALL preserve supported Vesta and Pino content without holding all expanded payloads in memory. (AC5, AC6)

## Open questions
None.
