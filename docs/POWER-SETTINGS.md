# Sensor Power Settings (firmware 0.1.15, app 0.1.125)

Tank Setup > Power Settings configures the physical sensor locally over Bluetooth. The default is a radar measurement and BTHome report every 15 minutes, a 5-second connectable window, and a 30-second quiet period after that window closes or a connection ends. Available readings are 5/15/30 minutes, windows 5/10 seconds, quiet periods 30/60 seconds. The maximum permitted quiet period stays inside the app's bounded connection retry policy.

The firmware stores timing in RAM because the factory flash layout has no dedicated safe settings partition. Battery replacement or an unexpected reset returns the sensor to defaults. The app remembers settings separately by physical MAC in its local storage. A read never overwrites an existing saved choice; Apply, Restore Defaults and Restore Previous Power Settings write to the sensor and read back the exact values. Clearing app data or moving to a new phone can erase the local backup.

For an OTA from a supported firmware, the app reads actual settings before uploading, includes them in the verified pending-update record, and attempts to restore and verify them after successful radar verification and image confirmation. If the sensor is older than 0.1.15 the characteristic is absent; do not fabricate a setting. If restoration fails, explicitly report that and retain the saved copy.

Wire protocol: diagnostic service c9c9b3ec-1cee-4f9e-b62c-9d8f6a1b6f10, power characteristic c9c9b3ec-1cee-4f9e-b62c-9d8f6a1b6f15, read/write exactly four bytes [format=1, radarMinutes, windowSeconds, quietSeconds]. Invalid selections, partial writes and unsupported formats are rejected. Factory flash layout, model and signing remain unchanged.

The default is an initial recommendation, not a measured battery-life guarantee. Longer intervals delay alert detection. This is a pilot build: validate monitoring, actual radar cadence, settings restoration, relay and cloud alerts, and battery endurance on real hardware before distribution.
