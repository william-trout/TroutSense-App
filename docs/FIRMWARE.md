# Firmware compatibility and backlog

Baseline: [rv-test commit 56383662](https://github.com/william-trout/xm126-bthome/tree/56383662e6a28200208bd1e6074169db9fdfe2f1), Actions artifact ID 16843359658. Source inspected, not the binary or the device. main is the older upstream import. The exact flashed image is not yet independently verified.

## Available in baseline
- BTHome v2 UUID FCD2, unencrypted flag 0x40. Packet ID uint8, battery uint8, MCU temperature signed LE16 /100 C, voltage LE16 /1000 V, valid distance LE16 mm and volume LE32 /1000 L. Missing distance means invalid, NOT zero/empty. Legacy packet 30/31 bytes. Fixed identity BLE address; no embedded serial.
- Bench: measurement every 5s; every result advertised, 5s advertising bursts, 30s connectable window, reopened 5s after closure/disconnect. Production upstream cadence differs (60s samples, 15min heartbeat, 2L change threshold, 300s closed window).
- Geometry GATT ...6f00, diameter ...6f01 and floor ...6f02 LE uint32 mm; unprotected writes. Cylinder volume not appropriate for RV tanks. Runtime detector config is separate from persisted geometry; geometry changes can affect range. App uses independent calibrated full/empty distances for fill height. Do not blindly write floor to firmware.
- Diagnostic service ...6f10: snapshot ...6f11 (300 bytes, format 2, six 44-byte frames, 10 peaks/frame, selected index, flags, 0.1mm/0.01dB, seq trailer, 24-byte config); config ...6f12 (28-byte read, active 24 bytes + state/revision; two 13-byte writes tagged 0 and 1, RAM only); curve ...6f13 (write page LE16 then read 12-byte header and up to 80 six-byte points; page 0 freezes curve). Full UUID prefix c9c9b3ec-1cee-4f9e-b62c-9d8f6a1b6f. Curves are magnitude, not actual CFAR thresholds. Snapshot and curve sequences may differ.
- mcumgr SMP BLE DFU available in existing firmware; use established external updater or WebUSB flasher for now. No in-app updater yet.

## Upcoming firmware changes (do not modify firmware from this app repo)
| Priority | Change | Reason / acceptance |
|---|---|---|
| P0 | Stable factory serial/device ID in GATT plus identity in both advertisements, or companion identity advertisement | iOS uses a per-central peripheral UUID, not the MAC. Connectable advertisement lacks service UUID. Need QR label, cross-phone/gateway mapping, no ambiguous registration. Preserve BTHome compatibility/31-byte limit; consider shortened-name removal or alternate payload. |
| P0 | Explicit product model, protocol and firmware build ID, capabilities | distinguish upstream, bench, production without guessing from name; expose read-only GATT metadata and include discoverable service UUID if possible |
| P0 | Authenticated ownership and protected config/DFU | current configuration and diagnostics allow nearby writes; commissioning flow and signed firmware, secure boot, recovery and ownership reset. BTHome data currently spoofable; define authenticated telemetry/replay protection and key provisioning before retail. |
| P0 | Production battery measurement | CR2477 discharge/load testing; current battery % curve is for LiPo. Validate voltage sag, usable life, peak current and lens/enclosure configuration. |
| P0 | RV range/echo selection | finalize after lens, enclosure, battery tests; use full/empty calibration independent of detector min/max; handle near-field, out-of-range, no peak, overflow, tilt and reflection; report explicit quality/validity |
| P0 | Production cadence | disable continuous bench advertising/verbose UART/curve capture by default; set heartbeat and report changes by distance or percent rather than cylindrical liters; reliable sample counter and uptime/boot ID; first alert may take 3 heartbeats if unchanged |
| P1 | User-triggered configuration window and live diagnostic mode | short bounded session, stream selected/all peaks and optional curve; exit/timeout restores low-power mode; read/write typed config with version, state, rollback and persistence for supported presets |
| P1 | Read current measurement on demand and explicit error status | eliminate waiting for heartbeat during initial setup; invalid measurements should not clear an alert |
| P1 | Geometry/config transaction semantics | confirm persisted writes, avoid conflicting floor and radar-range settings; supported noncylindrical profile or keep percentage/cloud math outside firmware |
| P1 | Secure BLE DFU integration | manifest, build/board compatibility, signature, battery check, progress, failure recovery, rollback and version verification |
| P2 | Optional local alert metadata | not required for phone/gateway/cloud alert evaluation; avoid expensive payload changes unless justified |

### App/gateway/cloud dependencies, not HEX changes
The pilot app assigns platform-local IDs manually. Gateway must be provisioned and explicitly map its stable MAC to cloud tank UUID; until factory serial ships, don't infer iOS UUID/MAC equivalence. Cloud needs HTTPS, per-customer accounts/device claims, least-privilege tokens, authenticated gateway, server-side alert scheduler, email verification and push delivery (APNs/FCM/Web Push), retention and monitoring. No real cloud URL is assumed deployed. Alerts use distinct packets, 3 consecutive default, over/under, 60 min repeat default, hysteresis, no repeat from stale/invalid values; no clearing on invalid data. Missed advertisements cannot be counted as fresh readings.

### Device chooser usability (v0.1.5 app)
Add a stable, human-readable unique suffix to the connectable advertisement name (e.g. XM126-A7C2), matching a printed label/QR and persistent hardware identity. Browser device choosers cannot be customized by the web app. Keep BTHome legacy advertising size constraints in mind; a longer name in the separate connectable advertisement can fit without enlarging telemetry packets. Design identity discovery so the app can match the short telemetry advertisement to the same unique suffix. Consider optional user-assigned advertised name only after ownership/security is implemented. Current firmware unchanged.

### Identity-name implementation
rv-test commit d29099ce8acb25d30fcc941fe4360e1c7657e91f generates `XM126 XX:XX:XX:XX:XX:XX` from the default BLE identity address on boot. Connectable advertisement uses the full name and GAP name; generic measurement advertisement name removed to preserve BTHome payload and prevent browser name conflicts. App supports both old and new names. Initial scan may need to wait for a named connectable window before receiving telemetry. Hardware verification and build pending; do not assume browser cached names change immediately.

Identity name separator update: rv-test commit da05be7872371afbaf14f2248c69b377c7ed65d4 uses `XM126 - XX:XX:XX:XX:XX:XX` (25 characters, 30-byte connectable advertisement including flags and name overhead). Firmware build and hardware verification pending.
