# Tank Monitor v0.1.90

Android 12+ Bluetooth scanning now explicitly declares that scan data is never used to derive location, and initializes the Capacitor Bluetooth library with its matching non-location option. Fine and coarse location permissions are restricted to Android 11 and older, where BLE discovery still needs them. No background location permission is requested. The independent background scanner, sensor payload validation and alert evaluator remain unchanged.

This addresses a documented Android permission restriction that may explain why foreground readings worked while the boot-started monitor registered successfully but received no scan results. See https://source.android.com/docs/core/permissions/tristate-perms and the Capacitor Bluetooth LE plugin Android permissions instructions. Android can filter some beacon advertisements with this flag, so XM126 telemetry and discovery must be tested on the physical phone before calling this fixed.

Install the signed upgrade without uninstalling, open once to verify readings, reboot, unlock without opening Tank Monitor, and verify nonzero packet and reading counters and repeated alerts. The browser version is bumped in sync.
