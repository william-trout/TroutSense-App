# Tank Monitor v0.1.89

Android background monitoring now uses a system-delivered filtered BLE scan via a mutable PendingIntent and non-exported broadcast receiver, rather than a process-bound scan callback. The scanner also matches the short XM126 telemetry name; existing identity and alert checks remain unchanged. Startup retries after one quiet minute for the first three registrations, then after five quiet minutes. The expanded ongoing notification reports registration status and attempts. No sensor firmware or web alert logic changes.

Device verification required: install, open once, verify a configured local tank, reboot, unlock without opening Tank Monitor, and watch for nonzero counters and repeated alerts. The Android alert-state/identity unit tests and manifest generation/idempotency check passed locally; full APK compilation is left to CI.
