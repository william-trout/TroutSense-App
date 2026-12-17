# Tank Relay integration
Target prototype: Seeed Studio XIAO ESP32-S3, USB powered. BLE discovery name: `TankRelay-<12 uppercase hex digits of stable device ID>`. Use a complete local name in a legacy advertising packet or scan response; the phone displays the expanded human-readable name. BLE discovery is not proof of ownership. Future provisioning must authenticate the device using a unique claim secret or equivalent proof, not the advertised ID.

App v0.1.19 supports discovery, locally persistent named relay records, and many-to-many proposed tank assignments. Relays are kept separate from XM126 diagnostics and firmware updates. No Wi-Fi credentials are collected, no relay is claimed, and no upload or alert handover occurs until relay provisioning, health reporting and authenticated configuration synchronization are implemented.

Future: continuous passive XM126 scanning; deduplicate bursts by sensor identity and measurement identity; shared site-level alert state; local authenticated REST API; TLS cloud reporting; Wi-Fi OTA with verified image and automatic reboot/rollback. Cloud email first; SMS optional. Phone-local notifications continue when app is active. Do not promise background phone notifications without a separately implemented and tested push service.


## Virtual hardware laboratory (MyTanks 0.1.33)

Open Demo from the main page or append ?demo=1. The same Nearby Devices, Tank Setup,
Alerts, Diagnostics, and MyRelays screens are used; a virtual transport emits three
BTHome XM126 advertisements and one TankRelay advertisement. Virtual sensor addresses
are 02:00:00:00:00:01 through :03 and relay ID is 020000000010. They initially have no
tank assignments. The Demo Settings accordion contains the sample setup and connectivity controls. Load Sample Sensors creates three tanks without a relay. Load Sample
Relay then configures the virtual relay and assigns the three tanks, but leaves Wi-Fi
disconnected. Synthetic readings go
through the production BTHome decoder and alert evaluator. Calibration is applied in
the app, not to the simulated physical water distance.

For manual setup, add the virtual relay, choose Demo RV Wi-Fi and assign tanks.
The Demo Wi-Fi control starts unchecked and disabled until the relay is configured.
Check it manually to bring the relay online; removing the relay clears and disables
the control again. The status reports coverage of the defined tanks. Uncheck Phone in Bluetooth
Range to stop phone advertisements while the relay continues to deliver assigned
measurements. Uncheck Relay Wi-Fi Connected to hold the latest reading per assigned
tank, then restore it to deliver the queued measurements. The mock gateway and phone
readings use identical identity/fingerprint, so duplicate deliveries do not count
twice toward alerts. Simulated time advances ten minutes every five seconds, or
manually with Next Reading under the MyTanks Bluetooth Simulation status. Pause freezes
the simulation clock and stops automatic phone and relay measurements; virtual discovery
remains available for setup. Next Reading advances exactly one step and stays in manual mode.
Restart Bluetooth Readings resumes automatic steps. The controls remain accessible even
with Demo Settings collapsed.

The mode uses an isolated in-memory session and never reads/writes live local storage,
claims physical devices, flashes firmware, uses real Wi-Fi credentials, uploads to
the cloud, or emits automatic system alerts. Exit Demo reloads into live mode; Reset
Demo starts fresh. Send Sample Notification is the only explicit opt-in to a real
device notification. Simulated provisioning, offline queue, cloud delivery and radar
frames are test doubles, not real ESP32 firmware or cloud-service integration.
