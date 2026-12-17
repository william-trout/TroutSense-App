# Tank Relay integration
Target prototype: Seeed Studio XIAO ESP32-S3, USB powered. BLE discovery name: `TankRelay-<12 uppercase hex digits of stable device ID>`. Use a complete local name in a legacy advertising packet or scan response; the phone displays the expanded human-readable name. BLE discovery is not proof of ownership. Future provisioning must authenticate the device using a unique claim secret or equivalent proof, not the advertised ID.

App v0.1.19 supports discovery, locally persistent named relay records, and many-to-many proposed tank assignments. Relays are kept separate from XM126 diagnostics and firmware updates. No Wi-Fi credentials are collected, no relay is claimed, and no upload or alert handover occurs until relay provisioning, health reporting and authenticated configuration synchronization are implemented.

Future: continuous passive XM126 scanning; deduplicate bursts by sensor identity and measurement identity; shared site-level alert state; local authenticated REST API; TLS cloud reporting; Wi-Fi OTA with verified image and automatic reboot/rollback. Cloud email first; SMS optional. Phone-local notifications continue when app is active. Do not promise background phone notifications without a separately implemented and tested push service.


## Virtual hardware laboratory (MyTanks 0.1.35)

Open Demo from the main page or append ?demo=1. The same Nearby Devices, Tank Setup,
Alerts, Diagnostics, and My Relays screens are used; a virtual transport emits three
BTHome XM126 advertisements and one TankRelay advertisement. Virtual sensor addresses
are 02:00:00:00:00:01 through :03 and relay ID is 020000000010. They initially have no
tank assignments. The Demo Settings accordion contains sample setup and phone range controls. Load Sample Sensors creates three tanks without a relay. Load Sample
Relay then configures the virtual relay, assigns the three tanks, and connects Wi-Fi. Synthetic readings go
through the production BTHome decoder and alert evaluator. Calibration is applied in
the app, not to the simulated physical water distance.

For manual setup, add the virtual relay, choose Demo RV Wi-Fi and assign tanks.
The My Relays Wi-Fi status and Pause Wi-Fi / Restart Wi-Fi link are separate from
the Bluetooth controls in My Tanks. Wi-Fi starts online when a relay is newly configured.
Removing or unconfiguring the relay disconnects and disables the control. The status
reports tank coverage. Uncheck Phone in Bluetooth Range to stop phone advertisements
while the relay continues delivering measurements. Pause Wi-Fi to queue the latest
assigned reading per tank, and Restart Wi-Fi to deliver queued measurements. The mock
gateway and phone readings use identical identity/fingerprint, so duplicate deliveries
do not count twice toward alerts. The simulation clock advances ten minutes every five
seconds while either automatic Bluetooth readings or relay Wi-Fi is active. Pause
Bluetooth to stop automatic phone measurements without stopping the relay; when both
are paused the clock waits for manual steps. Next Reading advances one step without
changing either control, and requests one manual Bluetooth reading if the phone is in
range and scanning. Virtual discovery remains available while automatic phone readings
are paused. Restart Bluetooth Readings resumes automatic phone measurements.

Switching away from the browser interrupts the virtual Bluetooth scan, just as in
a browser that stops Web Bluetooth scans on visibility loss. On returning to the same
page, elapsed wall time (five seconds per ten simulated minutes) is applied to the
virtual clock; an online relay catches up with the latest reading and recent alert
evaluations even if the browser suspended timers. Bluetooth remains stopped until
the user selects Restart Bluetooth Readings or Start Bluetooth Scan. The most recent
120 steps of relay/alert activity are replayed for very long absences; earlier steps
advance the clock without replaying individual alerts. A completely unloaded or
reloaded page starts a fresh demo session.

The mode uses an isolated in-memory session and never reads/writes live local storage,
claims physical devices, flashes firmware, uses real Wi-Fi credentials, uploads to
the cloud, or emits automatic system alerts. Exit Demo reloads into live mode; Reset
Demo starts fresh. Send Sample Notification is the only explicit opt-in to a real
device notification. Simulated provisioning, offline queue, cloud delivery and radar
frames are test doubles, not real ESP32 firmware or cloud-service integration.
