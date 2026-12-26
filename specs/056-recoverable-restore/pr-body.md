fix: recover interrupted restores before serving household data

## Why
A blocked photo could leave new records in place and old records deleted. A retry could then save a partial household as the safety copy.

## What changed
- Stage records and missing photos on the data volume. Save the original household before installing replacements.
- Resume interrupted installs from a verified manifest before opening stores, even with backups disabled. Stop on unexpected file contents.
- Preserve existing safety archives and document space requirements and recovery steps.

## Acceptance criteria
- [x] AC1 Preparation failures preserve originals (`TestRestoreBlockedPhoto`, `TestPrepareFailure`).
- [x] AC2 Recover before serving or stop (`TestInterruptedRestore`, `TestStartupChecksRecoveryWhenBackupsDisabled`).
- [x] AC3 Preserve the original across retries (`TestRetryRecovery`, `TestSafetyCopiesSameSecond`).
- [x] AC4 Preserve later edits and allow deliberate repeats (`TestRestore`).
- [x] AC5 Retain Vesta and Pino data (`TestRestore`, `TestManySealedRecords`).
- [x] AC6 Process large archives one record at a time (`TestManySealedRecords`).

## How to verify
```sh
make test
go test -race -count=3 ./internal/backup
GOMEMLIMIT=10MiB go test -count=1 -run '^TestManySealedRecords$' ./internal/backup
```

## Follow-ups
Legacy archives lack a complete photo inventory for each generation. Recovery cannot recreate missing source photos. Process interruptions were tested. Physical disk loss and power failure remain outside scope.

Spec: `specs/056-recoverable-restore/spec.md` · Plan: `specs/056-recoverable-restore/plan.md`

Closes #56
