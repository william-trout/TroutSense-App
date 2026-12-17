# Tank Relay integration
Target prototype: Seeed Studio XIAO ESP32-S3, USB powered. BLE discovery name: `TankRelay-<12 uppercase hex digits of stable device ID>`. Use a complete local name in a legacy advertising packet or scan response; the phone displays the expanded human-readable name. BLE discovery is not proof of ownership. Future provisioning must authenticate the device using a unique claim secret or equivalent proof, not the advertised ID.

App v0.1.19 supports discovery, locally persistent named relay records, and many-to-many proposed tank assignments. Relays are kept separate from XM126 diagnostics and firmware updates. No Wi-Fi credentials are collected, no relay is claimed, and no upload or alert handover occurs until relay provisioning, health reporting and authenticated configuration synchronization are implemented.

Future: continuous passive XM126 scanning; deduplicate bursts by sensor identity and measurement identity; shared site-level alert state; local authenticated REST API; TLS cloud reporting; Wi-Fi OTA with verified image and automatic reboot/rollback. Cloud email first; SMS optional. Phone-local notifications continue when app is active. Do not promise background phone notifications without a separately implemented and tested push service.


## Virtual hardware laboratory (MyTanks 0.1.39)

Open Demo from the main page or append ?demo=1. The same Nearby Devices, Tank Setup,
Alerts, Diagnostics, and My Relays screens are used; a virtual transport emits three
BTHome XM126 advertisements and one TankRelay advertisement. Virtual sensor addresses
are 02:00:00:00:00:01 through :03 and relay ID is 020000000010. They initially have no
tank assignments. The Demo Settings accordion contains sample setup and phone range controls. Load Sample Sensors creates three tanks without a relay. Load Sample
Relay then configures the virtual relay, assigns the three tanks, connects Wi-Fi, and opens the required cloud provisioning form. Synthetic readings go
through the production BTHome decoder and alert evaluator. Calibration is applied in
the app, not to the simulated physical water distance.

For manual setup, add the virtual relay, choose Demo RV Wi-Fi and assign tanks. After saving, the Provision Relay dialog requires demo ownership code DEMO-0010, cloud URL, username, and password; create or sign in to a fictitious account. Only a registered relay unlocks the Cloud Notifications section.
The My Relays Wi-Fi status and Pause Wi-Fi / Restart Wi-Fi link are separate from
the Bluetooth controls in My Tanks. Wi-Fi starts online when a relay is newly configured.
Removing or unconfiguring the relay disconnects and disables the control. The status
reports tank coverage. Uncheck Phone in Bluetooth Range to stop phone advertisements
while the registered relay continues delivering measurements. Pause Wi-Fi to queue the latest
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
the cloud. Exit Demo reloads into live mode; Reset Demo starts fresh.
Send Sample Notification sends one real notification. In v0.1.37, Enable Phone
Notifications in Bluetooth Setup explicitly requests real device permission and
enables real, DEMO-labeled notifications for direct simulated Bluetooth alerts
(initial and repeat) via the same transport as live mode. The opt-in is session-only
in Demo and resets on reload/exit. The alert cooldown is unchanged; simulated cloud
email/push delivery and background catch-up never send real notifications. Simulated provisioning, offline queue, cloud delivery and radar
frames are test doubles, not real ESP32 firmware or cloud-service integration.

## Customer cloud provisioning (v0.1.36)

Sensor-only customers never see cloud settings. Local notifications are an independent
device permission and local opt-in under Bluetooth Setup. Relay Setup initiates cloud
account creation/sign-in after Wi-Fi and tank assignments are saved. The default
proposed endpoint is https://tank-monitor.troutfin.com. Registration requires Wi-Fi,
an authenticated account and the unique relay ownership code. Remote monitoring and
cloud notification settings become available after relay registration; emails and
push notifications are optional, never prerequisites for readings. Temporary Wi-Fi
loss does not invalidate ownership. Sign-out stops phone cloud retrieval, not relay
uploads. A previously registered relay allows sign-in while out of Bluetooth range.

The demo implements a test-double cloud account store and ownership checks, independent
relay ingest and alert evaluation, and optional simulated email/push delivery records.
Its credentials, accounts, claims and settings are in memory only, with no network
access. DEMO-0010 and the sample account are synthetic, never production credentials.
The production UI does not collect credentials until a real authenticated service and
relay provisioning transport exist. It no longer submits phone readings to the
old single-household prototype API; legacy URL/token/email settings are ignored,
and the prototype server accepts readings only from its gateway credential.

Production design: store account identity and notification preferences on the cloud.
An unused issued package code authorizes the first claim and is then bound to the relay MAC.
Issue a separate random revocable device credential, transfer it over authenticated
local Bluetooth, store securely on the relay, and store only its digest server-side.
Never send customer passwords to a relay. User-session authentication and device
authentication must be independently scoped to the account and device. Push delivery
and remote sign-in from a new installation are future work. The old single-household
prototype server is not a public multi-tenant production backend.


In v0.1.38, enabled local device notifications no longer also show an in-page
popup. Tank cards and demo event history remain available. The Phone Notifications
panel offers a test and reports accepted notification requests or errors. The web
implementation calls persistent service-worker notifications, not browser dialogs.
Actual Android notification visibility depends on browser site/OS permissions
and browser mode; private browsing is not a supported notification environment.
The browser cannot guarantee or inspect Android's notification shade.

## Relay provisioning form (v0.1.39)
Load Sample Relay and manual Relay Setup both require entering the issued demo
ownership code, URL, username, and password before a new relay can be registered.
The sample relay shortcut only preassigns tanks and simulates connecting Wi-Fi.
Cancellation or an invalid code leaves a new relay unconfigured. Cloud Notifications remains separate, collapsed, and unavailable
until a relay has been claimed. An already registered relay can be reattached
by its authenticated owner without reusing its consumed code.

Manufacturing plan (revised v0.1.45): generate a batch of unique high-entropy
one-time claim codes and print one per package. Store a protected digest of each
code and a nullable claimed MAC in the cloud. No MAC-to-code association is
required at initial flashing or packaging. See [CLOUD-ADMIN.md](CLOUD-ADMIN.md)
for on-demand label/QR issuance and user group permissions. In one transaction, authenticate or
create the account, consume an unused code by assigning the discovered MAC, and
register the relay to the account with a separate issued credential. A rejected
request consumes nothing. Secure physical relay pairing and private package
codes remain necessary; possession of a code authorizes the first claim. This
must not run during ordinary OTA or service reflashing. The demo contains a small
fictional pool and no production credentials.

## Cloud API simulation (v0.1.40)

Cloud account provisioning, configuration, relay-only reading ingestion,
phone retrieval, and cloud notifications now cross a JSON request/response
boundary through an in-memory API emulator. See [Cloud API v1](CLOUD-API.md)
for the endpoint contract and test plan. Demo Settings > Cloud API Simulation
can simulate API downtime independently from Wi-Fi or Bluetooth and inspect
recent request methods, paths and response status codes without credentials.


## Unified relay setup and phone notifications (v0.1.41)

Each tank's Alerts dialog exposes the shared phone-notification preference and
test button. Enabling it dismisses any existing in-page banners, suppresses
all subsequent in-page alert notices (even on device notification delivery
failure), and collapses the optional demo activity history. Android system
notifications are still controlled by the site/browser and OS. The demo opt-in
now persists across refresh/reset in a separate browser preference; it never
writes the live app's notification preference.

Add Relay and Load Sample Relay open the same complete setup dialog with Wi-Fi,
ownership code, cloud URL, username, password, and tank assignments. New
registration uses one Provision button: the cloud authenticates an existing
account or creates a new one atomically with a successful claim. As of v0.1.45,
the demo prefills editable package code DEMO-0010, username demo-account, and
password demo-only. Field validation errors are displayed beside their controls;
cloud outages and other general errors stay inside Relay Setup. As of v0.1.46
both passwords have reveal/hide controls, reset to masked each time the dialog
opens, and provisioning progress/errors also appear beside the action buttons.
Cancel or invalid credentials leave a new relay unconfigured; only successful
registration saves the relay. Previously claimed relays can be edited or
reattached by the signed-in owner without reusing the ownership code. Cloud
notification settings remain separate and optional. Live mode still cannot
perform physical relay/cloud provisioning until the real transports exist.

## Cloud-owned relay alerts and optional Bluetooth (v0.1.48)

As of v0.1.48, assigned and provisioned relays are the source of unattended
monitoring: the relay uploads readings, cloud evaluates alert rules and cooldown,
and cloud delivers email/push. A cooldown begins only when an alert has an enabled delivery channel. My Tanks displays authoritative cloud alert state
but does not independently evaluate alert delivery for relay-assigned tanks,
even if direct Bluetooth data arrives or the phone is signed out. Unassigned
tanks retain phone-local alert evaluation. The simulator logs cloud delivery;
if cloud push is enabled and the phone has enabled notifications, a new mock
cloud event can display a real phone notification while the browser is open.
No historical push is replayed on sign-in or resuming a suspended browser.
Production unattended delivery requires the real cloud notification service;
the native app receives push rather than generating duplicate alerts.

Once every tank is assigned to a Wi-Fi-configured relay registered to the
signed-in account, My Tanks hides the Bluetooth monitoring prompt and does not
automatically restart scanning. A transient loss of relay Wi-Fi or cloud access
does not re-enable that prompt; the relay's status and stale readings report the
failure. Optional Bluetooth discovery/diagnostics remain available for manual
local fallback. Demo Settings exposes the optional Bluetooth simulation controls
while Next Reading stays on the dashboard. Partial coverage, removing a relay,
or signing out restores the Bluetooth monitoring controls because the phone
cannot rely exclusively on authenticated cloud data.

## Virtual relay management (v0.1.43)

Relay cards now offer Health, covering firmware, uptime, Wi-Fi, cloud contact,
last measurement upload and independent sensor reception. The virtual relay can
switch networks, restart, and emulate cloud-command or local Wi-Fi firmware
updates, including verification failure, failed boot and rollback. Demo Settings
> Relay Simulation exposes local-network access, sensor reception and the next
update failure mode. See [Relay management contract](RELAY-MANAGEMENT.md) and
[Cloud API](CLOUD-API.md) for the behavior and proposed transport details.
