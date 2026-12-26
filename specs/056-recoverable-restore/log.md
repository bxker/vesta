Intake at d91a89c. Carried #55 post-merge records from 055-backup-photo-retry. No live targets.

## brainrc-analyst · restore recovery · done
**Did** Defined six acceptance criteria and one outcome measure. Zero open questions.
**Evidence** Restore in internal/backup/backup.go, startup in cmd/vesta/main.go, existing TestRestore and #56. Baseline go test -count=1 ./internal/backup passed.
**Changed files** specs/056-recoverable-restore/spec.md
**Open issues** None.
**Next** Spec approval before recovery design.
