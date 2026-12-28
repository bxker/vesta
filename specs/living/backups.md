# backups

Keep restorable household snapshots and their photos together.

### Incomplete nightly backups
A failed photo copy SHALL leave the previous successful backup visible and prevent pruning. (AC1)
_Last changed by 055-backup-photo-retry._

### Nightly retry
A repaired destination SHALL allow the same night's backup to complete across restarts with all required photos intact. (AC2)
_Last changed by 055-backup-photo-retry._

### Pre-update retry
Only completed pre-update backups SHALL suppress another attempt for the same version. (AC3)
_Last changed by 055-backup-photo-retry._

### Restore recovery
After interruption Vesta SHALL recover a complete generation before serving, or refuse startup if recovery cannot finish. (AC1, AC2, AC3)
_Last changed by 056-recoverable-restore._

### Restore safety and repeatability
Recovery SHALL preserve pre-restore data, honor completed restores and support deliberate repeats. (AC3, AC4)
_Last changed by 056-recoverable-restore._

### Restore compatibility and memory
Vesta SHALL preserve supported Vesta and Pino content without holding all expanded payloads in memory. (AC5, AC6)
_Last changed by 056-recoverable-restore._
