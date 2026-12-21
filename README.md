# XM126 Tank Monitor

One HTML/CSS/JavaScript application for a web/PWA front end and native Android/iOS via Capacitor. Native BLE scans advertisements directly; browser support is optional/experimental. A gateway is required for dependable unattended monitoring.

Firmware baseline: william-trout/TroutSense-xm126 rv-test, commit 56383662e6a28200208bd1e6074169db9fdfe2f1 (latest listed build artifact at time of inspection). Actual flashed image must be confirmed on hardware.

**Phone compatibility and purchase requirements:** See [Quick Start and User Guide (pilot draft)](docs/QUICK-START.md). An iPhone/iPad using the PWA requires a Relay for readings and cloud alerts; local Bluetooth setup and maintenance still require a supported device.

See docs/FIRMWARE.md and docs/BUILD.md for compatibility, outstanding changes and setup.

## Demonstration mode (v0.1.1)
Tap **Demo mode** in the header to simulate three RV tanks without a sensor or cloud connection. The fresh tank drains; gray and black fill, then reverse to clear alerts. Demo-only clock advances ten minutes every five seconds. Pause, advance one reading, reset or exit. Simulated readings and alerts are memory-only and never use BLE, email, notification or cloud ingestion paths.
