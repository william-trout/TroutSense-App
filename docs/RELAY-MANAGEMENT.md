# TroutSense Relay management — demo contract v0.1.43

The following is the working UI/behavior specification to use when implementing
physical ESP32-S3 firmware and cloud transport. Today all relay operations are
in-memory emulation. No hardware, Wi-Fi settings, real server, or actual firmware
binary are affected.

## Customer workflows

- **My Relays → Setup:** choose network and assign tanks. The initial relay
  registration requires ownership code, cloud URL, username and password.
  The simulator offers Demo RV Wi-Fi and Demo Hotspot, both with fictitious
  password demo-wifi. Changing networks requires local Bluetooth range and valid
  credentials. A failed Wi-Fi authentication retains the previous configuration.
  The fake password is cleared from the form after saving; never log a real
  Wi-Fi password or send it to the cloud. Ordinary Wi-Fi changes preserve
  ownership, tank assignments and firmware.
- **My Relays → Health:** current local report when an authenticated local
  connection is available; otherwise the last authenticated cloud report.
  Report firmware version, uptime, network/connection/RSSI, last cloud contact,
  last upload, pending readings and reception time/RSSI for each assigned tank.
  A stale sensor is separate from a stale relay.
- **Health → Firmware Updates:** check available version, then either request
  a cloud-managed update or initiate on the local Wi-Fi network. Show progress
  and outcome, allow closing while an update runs, and preserve tank settings.
  New network configuration is blocked while firmware is being installed.
- **Health → Restart Relay:** authenticated local restart, clears reception
  cache, temporarily interrupts relay service, resets uptime and resumes using
  the previous configuration. No factory reset or ownership transfer.
- Cloud notifications, phone notifications and cooldown use existing demo
  workflows. Only the relay uploads readings and health; the phone reads
  its account's data.

## Integration contract

Local operations are direct virtual-device calls today. The real transport must
authenticate the local owner/session; Bluetooth range or LAN membership alone
is not authorization. Proposed local operations are read health, scan/select
Wi-Fi networks, apply Wi-Fi credentials with verified reconnect and rollback,
restart, discover available authenticated firmware, start firmware update, and
read update progress. Local OTA is constrained to an authenticated local
connection. Do not expose the relay's local admin service to the public Internet.
Cloud management is initiated by a relay heartbeat request returning the owner's
queued command; see CLOUD-API.md. Physical deployment needs signed firmware
and persistent job/state handling across reconnects and reboots.

The emulator includes one virtual factory version 0.1.0 and one available
version 0.1.1. Simulated state transitions: downloading → verifying → restarting
→ checking → confirmed. The verification failure path leaves firmware unchanged;
failed boot simulates rollback to the prior version. Download and confirmation
wait during Wi-Fi loss. The demo advances update stages with its simulation
clock (Next Reading or automatic ticks), not real byte transfer. A local
update can be tested with the cloud API disabled using the virtual catalog.

## Demo scenarios

Load Sample Sensors, Load Sample Relay, provision with DEMO-0010. In Demo
Settings → Relay Simulation, vary phone LAN access, phone Bluetooth range,
the individual sensors in relay range, and the next update result (normal,
image verification failure, failed boot). Wi-Fi and cloud API can separately
be paused. Tests should exercise:

1. Local and remote Health; stale sensor while relay heartbeat remains healthy.
2. Valid/invalid Wi-Fi change; retain working settings after failure.
3. Remote firmware job queued during Wi-Fi loss and picked up after reconnect.
4. Failed boot/rollback, then successful local update, preserving assignments.
5. Local firmware update while cloud unavailable; continued current firmware
   and fresh tank readings after restoring cloud.
6. Restart, uptime reset, reconnection; no duplicate phone alerts after recovery.

Real cloud authentication, email/push delivery, physical ESP32 firmware, and
native OS background operation remain separate future integrations.
