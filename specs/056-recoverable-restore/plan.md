# Plan: Recover interrupted restores before serving data

Spec: [spec.md](spec.md) · Status: approved

## Callouts
- **New dependencies:** none. Go standard library only.
- **Public API / contract changes:** no HTTP, archive or environment changes. Startup resolves pending work even when backups are disabled.
- **Migrations / data changes:** no migration. Reserve private staging and pending directories under DATA_DIR. Finish recovery before downgrading to a binary that ignores them.
- **Security triggers touched:** archive paths, file modes and journal decoding. Require security review. Keep sealed data opaque and log no contents.
- **Domains:** brainrc-go-service.
- **Environments affected on deploy:** Vesta startup on existing data and backup mounts. No infrastructure edits or live tests.
- **Destructive or replacing changes:** only an explicitly requested restore replaces managed records and removes obsolete ones. Preserve immutable photos, unrelated files and the pre-restore archive.

## Approach
Keep the mounted data root in place. Reuse backupName, oldPath, eachFile and the dataFile and photoFile allowlists. Stream records and missing shared photos to a private staging directory on the data filesystem. Check the archive through gzip EOF, reject invalid paths, duplicates and malformed records, and preflight destinations. Bound memory by file metadata and streaming buffers or one record. Preserve supported legacy layouts.

Before changing live files, use Backups.write for a verified safety archive with a collision-free label, without pruning. Sync staged data and a manifest of the requested label, expected paths, content digests and obsolete records. Rename the staging directory to pending and sync its parent. This is the decision to finish the restore. Discard only recognized unfinished preparation before that decision.

On every startup, check for pending work before opening stores, changing restored.txt or starting another backup. Validate the manifest and confine operations to the data root. Finish installing photos and records by same-filesystem rename. If already moved, verify the installed file matches the manifest. Remove obsolete records idempotently. Sync affected directories and publish restored.txt last using statefile.WriteAtomic. Rename pending out of the recovery path before cleanup. A restart can repeat each step without the source volume or a second safety backup. If recovery cannot prove completeness, stop with repair guidance and preserve evidence.

## Risks
- Space for staged records, missing photos and a separate safety archive is required. A full disk during preparation must leave live data untouched. A failure after the decision must keep startup blocked until recovery succeeds.
- A single rename cannot swap a mounted root. Startup is the exclusive writer. This design guarantees consistency at service startup, not to external readers during restore.
- Old archives lack a per-generation photo inventory. Preserve the shared immutable photo convention. No attempt to reconstruct absent historical files.

## Test strategy
Use temporary volumes and deterministic faults across preparation, publication, each install/removal, marker writing and cleanup. Restart with fresh objects, change or clear configuration and interrupt recovery again. Compare bytes and reopen stores. Exercise the original safety archive, same-second collisions, sealed fixtures, Pino names, large input and undo-after-success behavior. Run make test, uncached race tests, build, vet, lint, formatting and module checks.

## Tasks
- [x] **T1** [agent: brainrc-test-writer] Capture the blocked-photo regression and unsafe archive cases with disposable fixtures
  - files: `internal/backup/restore_test.go`
  - criteria: AC1, AC5
  - review: each
- [x] **T2** [agent: brainrc-implementer] Stream and validate staged records and photos without changing live files
  - files: `internal/backup/stage.go`, `internal/backup/stage_test.go`, `internal/backup/backup.go`
  - criteria: AC1, AC5, AC6
  - review: each
  - after: T1
- [x] **T3** [agent: brainrc-implementer] Publish a recoverable manifest and replay installs, removals and completion safely
  - files: `internal/backup/recovery.go`, `internal/backup/recovery_test.go`
  - criteria: AC2, AC3, AC4, AC5
  - review: each
  - after: T2
- [x] **T4** [agent: brainrc-implementer] Wire Restore to staging and replay, preserve unique safety copies and handle startup with backups disabled
  - files: `internal/backup/backup.go`, `internal/backup/restore.go`, `internal/backup/restore_test.go`, `cmd/vesta/main.go`, `cmd/vesta/main_test.go`
  - criteria: AC1, AC2, AC3, AC4, AC5
  - review: each
  - after: T3
- [x] **T5** [agent: brainrc-implementer] Exercise repeated interruptions, restart matrix, compatibility and memory with integrated fixtures
  - files: `internal/backup/interrupt_test.go`, `internal/backup/restore_test.go`, `internal/backup/recovery.go`, `internal/backup/restore.go`
  - criteria: AC1, AC2, AC3, AC4, AC5, AC6
  - review: each
  - after: T4

Document space requirements, failure recovery and downgrade precautions in README.md during the document stage.
