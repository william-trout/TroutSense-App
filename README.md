# XM126 Tank Monitor

One HTML/CSS/JavaScript application for a web/PWA front end and native Android/iOS via Capacitor. Native BLE scans advertisements directly; browser support is optional/experimental. A gateway is required for dependable unattended monitoring.

Firmware baseline: william-trout/TroutSense-xm126 rv-test, commit 56383662e6a28200208bd1e6074169db9fdfe2f1 (latest listed build artifact at time of inspection). Actual flashed image must be confirmed on hardware.

**Phone compatibility and purchase requirements:** See [Quick Start and User Guide (pilot draft)](docs/QUICK-START.md). An iPhone/iPad using the PWA requires a Relay for sensor setup, readings, maintenance and Cloud alerts. Use the Relay's Wi-Fi captive portal for initial setup; the phone does not need Bluetooth.

See docs/FIRMWARE.md and docs/BUILD.md for compatibility, outstanding changes and setup.

## Demonstration mode (v0.1.1)
Tap **Demo mode** in the header to simulate three RV tanks without a sensor or cloud connection. The fresh tank drains; gray and black fill, then reverse to clear alerts. Demo-only clock advances ten minutes every five seconds. Pause, advance one reading, reset or exit. Simulated readings and alerts are memory-only and never use BLE, email, notification or cloud ingestion paths.


### Network-first relay (0.1.176)

The regular Tank Monitor PWA at https://william-trout.github.io/TroutSense-App/ and signed Android APK publish from `main`. The previous preview URL remains compatible during migration.

1. With the relay 0.1.18 test firmware, join its setup hotspot. Obtain the relay-specific Wi-Fi password from the USB flasher's factory-hotspot command if this is an initial flash. No account or ownership code is required at this stage.
2. Select a Wi-Fi network on the relay's local setup page, enter its password and copy the Relay Setup ID. Rejoin your normal network. The relay saves Wi-Fi across restarts.
3. In Tank Monitor, select Add Relay, create or sign in to a Cloud account, and enter the Relay Setup ID and printed ownership code. No second hotspot connection is required.
4. With a relay present, discover and claim nearby sensors via the relay; sensor 0.1.20 is required for confirmed factory reset on removal. Without a relay, the Android direct-BLE workflow remains optional, with optional Cloud sync.
5. Wait for hardware confirmation when removing a relay or sensor before reusing its ownership code. An offline device cannot be confirmed reset.

The low-power Bluetooth pilot pairs sensor 0.1.21 with relay 0.1.29. The sensor announces availability every 2 seconds by default, sleeping between radio events rather than running repeated connection windows. Radar readings still default to every 15 minutes; legacy sensors retain their window and quiet-time settings. Install the relay update first, then the sensor update, and read Power Settings to verify the new Bluetooth Connection Interval. Hardware connection latency and battery savings still need measurement.

Firmware remains a pilot until verified on the physical sensor and relay.

### 0.1.184 relay-first operations
Both PWA and native Android installations use their registered relay for sensor
radio operations and suppress phone monitoring when a relay is registered.
Phone-only installations retain direct Bluetooth. Relay 0.1.32 or newer uses
self-contained capture and settings jobs (one secure sensor session per action);
older relays retain the existing command sequence. Relay OTA and diagnostics
continue to use their recoverable existing job protocols.
