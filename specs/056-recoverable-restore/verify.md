# Verify interrupted restore recovery

Run at 2026-12-26T22:51:30Z on eaecb321db3730e06d27eb725ba683587bc1006d. Disposable storage only.

## Checks
| Check | Command | Result |
|---|---|---|
| Go | go test -race -count=1 ./... | Passed all 8 packages containing tests |
| Project | make test | Passed Go race tests, JS parsing, all 95 JS tests and the version script |
| Repetition | go test -race -count=3 -run 'TestRestoreBlockedPhoto\|TestInterruptedRestore\|TestRetryRecovery\|TestStageInterruptedWrite' ./internal/backup | Passed all three runs |
| Build and vet | go build ./... and go vet ./... | Passed |
| Formatting and modules | gofmt -l . and go mod tidy -diff | No changes |
| Lint | GOFLAGS=-buildvcs=false make lint | Zero issues with Go 1.25.1 and golangci-lint 2.5.0 |
| Diff | git diff --check main...HEAD | Passed |

## Acceptance criteria
| Criterion | Evidence | Result |
|---|---|---|
| AC1 | TestRestoreBlockedPhoto failed on the original implementation and passed after the fix. TestPrepareFailure, TestStageInterruptedWrite, TestRestoreInvalidRecords and TestRestoreConfinesPhotos check preparation failures. | Pass |
| AC2 | TestInterruptedRestore reconstructs nine interruption boundaries. TestReplayMovedRecord refuses unexpected bytes. TestStartupChecksRecoveryWhenBackupsDisabled blocks incomplete startup. | Pass |
| AC3 | TestRetryRecovery blocks a photo and then a marker across two restarts with a changed label. TestSafetyCopiesSameSecond and TestSafetyPreservesPinoLabel preserve both label formats. | Pass |
| AC4 | TestRestore and TestInterruptedRestore cover retry after later edits and deliberate repeats. | Pass |
| AC5 | TestRestore reopens stores. TestManySealedRecords checks a legacy archive with opaque fixture data, accounts, push and binary photos. | Pass |
| AC6 | TestManySealedRecords passed with a 10 MiB soft Go memory limit and 16 MiB of expanded record payload. GC traces showed up to 4 MB at collection boundaries. | Pass |

## Notes
A separate disposable process test killed the restore after the second and 66th record replacements in each of three trials, then removed access to the source volume. All 160 records matched after recovery in every trial. Only one safety backup existed per trial.
The sandbox initially denied loopback for Go test servers. Both full runs passed with loopback enabled.
The memory check measures Go heap behavior, not peak RSS. Disk errors were injected. No hardware power loss, production volume, browser decryption or live household was tested.
