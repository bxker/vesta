Verify restore safety seven days after deploying #56

Seven days after deployment, run `go test -count=3 -run '^TestRestoreBlockedPhoto$' ./internal/backup` on the released revision using only disposable fixtures. Record the revision and results here. The target is zero of three failed photo preparations changing household records. The baseline was three of three.
