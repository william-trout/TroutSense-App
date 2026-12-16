# Build and test

Use Node 22.13+ and npm. Run npm install, npm test, npm run build. Preview via npm run dev or serve dist/ over HTTPS. Set GitHub Pages source to a built dist artifact (not unbundled source). Service worker handles local shell/cache only; no offline cloud data is synthesized.

Native: npm install; npx cap add android; npx cap add ios; npm run native:sync. Android Studio and JDK 21 for Android, macOS/Xcode for iOS. Generated native directories deliberately not committed; make these changes to the generated projects before distribution:
- iOS Info.plist NSBluetoothAlwaysUsageDescription = "Read nearby tank sensors and configure your tank monitor." Do not claim continuous background monitoring. For old iOS versions add NSBluetoothPeripheralUsageDescription if needed. No background entitlement yet.
- Android verify merged manifest BLUETOOTH_SCAN, BLUETOOTH_CONNECT and legacy location requirements; do not request background location for this foreground pilot; notification runtime permission. Use plugin permission dialogs and system app settings. Test with screen locked and battery saver; no guarantees.
- Add native launch icons (SVG placeholder included; build generates 192/512 PWA icons; prepare App Store icons separately), signing, privacy disclosures, build/release provisioning. App ID is provisional.
- Android: npx cap open android; build debug APK and install; iOS: npx cap open ios, sign and deploy with Xcode/TestFlight.
- Native foreground BLE works in principle on both platforms; hardware test required. Safari PWA cannot scan BLE; Chromium advertising APIs are experimental. No automatic enabling or bypass of OS permissions.
- Local notification permission via button. No background alert guarantee or remote push yet; cloud email provides an independent channel once SMTP and gateway are connected.

## Pilot cloud API
One household per server instance; NOT a multi-tenant customer service. Run with environment variables APP_TOKEN and GATEWAY_TOKEN (distinct 32+ random chars), SMTP_URL and SMTP_FROM (optional for email), ALLOWED_ORIGIN (exact web origin), PORT and DB_DIR. npm run server listens at 127.0.0.1:8787. Reverse proxy HTTPS at the chosen domain, restrict CORS, store secrets server-side and back up SQLite. No app token hardcoded. Native localhost origins explicitly permitted, but bearer auth required. Email address is operator-entered, not verified. SMTP outbox retries (at-least-once delivery); monitor logs. For real service replace pilot auth and add rate limits, per-device claims, verified addresses, push and durable operations.
- GET /api/tanks (app bearer token) returns configs, last readings and alert state.
- PUT /api/tanks (app token) replaces complete household configuration; explicit user confirmation. Body {tanks:[...],email:"..."}.
- POST /api/readings (gateway or household app token) {tankId:"UUID",reading:{packetId:1,fingerprint:"hex BTHome payload",distanceMm:123,observedAt:Date.now(),batteryPct:90,voltageV:3.0,rssi:-65}}. Use null distance on invalid radar. Gateway clock must be synced; source stamp from capture, not delivery. Map MAC to tank ID during provisioning; native iOS aliases are local only. Duplicate bursts and older timestamps ignored. Distinct new readings drive alerts; timer repeats only while fresh (35 min default). Last readings persisted to SQLite.
- App cloud refresh pulls latest readings and imports newly discovered cloud tank configs; local edits are authoritative on explicit upload. Avoid simultaneous config edits on multiple phones until conflict handling is implemented. Session token is not persistent secure storage. Phone also posts received telemetry when cloud is configured; no offline upload queue in this pilot. Local notifications are suppressed with cloud configured to avoid duplicate alerts, with fallback on failed upload; remote notifications are email only for pilot.
- Example testing: upload tank config in app, copy UUID from GET /api/tanks, POST three separate readings crossing threshold from test gateway, check persisted alert state and email. Use different packet IDs or fingerprints. Simulate invalid, stale and clear samples. Do not use real alert email until opted in.
- Existing tank-monitor repository is separate; gateway implementation and production hosting are not changed here.

## Acceptance checklist
1. npm install/build/test on CI; install PWA and verify offline reload; confirm native APK / signed iOS build separately.
2. Android and iOS actual hardware discover XM126 BTHome packets (check serviceData key), stable local alias, invalid packet handling, multiple sensors.
3. Verify calibration against measured distances and range limits, low battery, missing data and stale status.
4. Open diagnostic GATT window, read 300-byte snapshot and paged curve on both OSes, compare existing flasher results; staged config then poll revision/state; restart scan after disconnect.
5. Gateway mapping, HTTPS auth, persistent last reading, alert confirmation/repeat/clear/stale and SMTP delivery; test power/network loss.
6. Do not ship bench firmware or pilot single-household server as retail product.

## Demo acceptance
Open the app with Bluetooth off and no cloud token. Tap Demo mode, verify three sample tanks with simulated temperature and battery, observe initial and repeat alerts then clearing, pause/step/reset, and exit to unchanged real tanks. The demo uses the production level and alert engine but does not persist or send demo data. `npm test` includes isolated simulation and alert lifecycle tests.

## v0.1.2 dashboard
Distance-only setup; no volume input. Old local capacity field ignored/removed on load. Live tanks created only from scan results. Setup and Alerts are separate dialogs. Diagnostics per tank captures individual batches and exports accumulated chosen/peak CSV with the bench flasher columns, or JSON. Continuous polling and flasher graph parity remain pending. Demo can edit setup/alerts in memory but cannot access real diagnostics. Browser permission settings managed by browser; native app permissions button only.

## v0.1.3 diagnostics
Capture 10 distinct firmware sequences in a single connection, progress and stop, 3-minute collection timeout, partial history preserved. Optional raw magnitude pages, one versioned JSON export with filtered/peak values, configuration and flags. Settings match flasher fields; Apply waits for verified active configuration/revision, RAM-only. Browser uses separate chooser and rejects mismatched device ID; native uses assigned ID. Recheck scanning after GATT session. Hardware verification pending.

## v0.1.4 browser Bluetooth
Browser discovery now uses the same Web Bluetooth requestLEScan and requestDevice/watchAdvertisements APIs as the XM126 flasher, while native apps retain the Capacitor BLE path. Pair / Watch can add multiple selected devices, one chooser at a time. Browser setup explains experimental flags, detects actual APIs, and disables unavailable actions. No webpage can silently modify browser flags or OS permissions. Keep the page open/active. Browser device IDs are origin/profile scoped; grants from flasher may not carry over, and if diagnostic chooser ID does not match the scanned tank, do not silently remap. Use native app or gateway on unsupported browser platforms. Test Android Edge/Chrome, Windows and macOS Chrome/Edge hardware separately; no physical verification yet.

## v0.1.5 sensor selection
Diagnostics is a collapsed dashboard section above Test demo; tank cards retain Setup and Alerts only. Both Pair / Watch and Diagnostics can target a known local device by advertised name, assigned tank name and browser/native ID. Unassigned discovered sensors may be diagnosed without defining a tank. Browser chooser labels are controlled by the OS/browser. A selected target must match the returned ID; otherwise no connection or writes occur. Device objects granted with required services are reused within the current app session. Across reloads, a chooser may be required. No guess/remapping across browser identities.

## v0.1.6 simplified Bluetooth
Supersedes v0.1.4/5 Pair / Watch UI. Foreground monitoring uses direct advertisement scanning only; no per-device pairing required. Browser Diagnostics shows known devices and assigned tank names, then invokes the browser chooser once with no preselected device. Exact returned ID identifies the tank; unknown IDs are unassigned and never auto-remapped. Capture/config operations reuse that explicit authorization; native diagnostics uses its own selector. If scanning is unavailable, Add Bluetooth to Browser opens instructions and copies the appropriate flags address; privileged browser settings cannot be opened or changed by website script. Pairing for GATT can work without advertisement scanning enabled, but does not enable it. Hardware verification pending.

## v0.1.7 saved sensor identity
Save discovered advertisement name and chooser-reported device name separately in local storage by browser/native device ID. Show Bluetooth name and ID on tank cards, Setup and known diagnostic sensor list; mark chooser name unconfirmed until observed. Existing tanks receive metadata on next scan/pair. Browser chooser remains controlled by the browser and can show identical names with current firmware. No firmware change.

## v0.1.8 display and notifications
Tank Monitor title, title-case controls, tighter top spacing, Fill Height inline, battery above sensor temperature, Last Reading lower right. Hysteresis remains an internal 2 percentage-point clear margin. Scan button toggles monitoring; Allow starts permission, Pair is diagnostics only. Demo initial/repeat alerts display dismissible in-app notices and remain in activity log; demo never sends actual email or OS notification. Live alerts also show in-app notices; OS notifications depend on permission, and pilot cloud email depends on a configured server/gateway. Remote push pending. Unique MAC name preferred over old cached generic names. Existing browser ID mappings retained; firmware identity name and physical testing pending.

## v0.1.9
Demo Send Test Notification explicitly requests notification permission and submits a labeled sample to the device via the same local notification function as live alerts. No real sensor, cloud, or email required. Automatic demo alerts remain in-app only. Supports old and new MAC-based Bluetooth names. System notification appearance depends on browser/OS settings and active service worker. Stop Bluetooth Scan stops local receipt, not sensor transmission.

## v0.1.10 monitoring controls
Start Bluetooth Scan remains visible only when not scanning; active monitoring is a status, not a prominent Stop button. Global Bluetooth Setup contains the troubleshooting-only Stop Bluetooth Scan control with confirmation; it affects all locally received sensors, not any single tank. Web scan active state checked on focus, visibility change and every two seconds. Start may still require a user gesture after a diagnostic session or browser suspension. The v0.1.9 real demo test notification remains unchanged.

## v0.1.11 Tank Color
Tank Setup offers five named swatches (blue, gray, brown, green, purple). Explicit choice persists with tank settings and is included in existing pilot cloud config uploads. Existing tanks without a color keep their name-derived defaults; new tanks follow name-derived default until manually selected. Demo changes stay in memory. Color does not affect calibration or alert calculations.

## v0.1.12 color picker fix
Explicit touch-friendly swatch buttons with selected state and a single hidden color value replace radio-group handling. Save reads that exact value, preserves other tank fields and surfaces save errors. Browser regression checks demo selection/save/reopen/next reading, plus live selection and reload persistence. Original device-specific failure was not reproduced on the user's phone.
