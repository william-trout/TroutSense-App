# TroutSense Cloud API v1 — executable demo contract

Status: draft implemented by the in-browser mock, not a deployed cloud service.
Base URL selected by Demo Settings: Emulated API uses https://emulated-api.invalid (never contacted); Live Demo API uses the HTTPS origin defined in the selected deployment configuration (`config/staging.json` or `config/production.json`). Production disables Live Demo by default. The production URL is not enabled.
All endpoints below have prefix `/api/v1`. JSON request and response bodies.
The mock transport uses the same method, path, bearer credential, status and JSON
body as the proposed HTTP interface. It never connects to the selected URL.

## Clients and trust boundaries

- Accounts are optional for direct Bluetooth monitoring. My Tanks uses a single in-memory user session returned by account creation/sign-in/provisioning. Account names, passwords and session tokens are never saved in browser storage.
- The Cloud Account panel is collapsed by default in Settings and Tank Setup. The main dashboard identifies an unsigned-in cloud account as required whenever a relay is defined, otherwise optional; Tank Setup retains its optional account backup flow. Relay provisioning expands it when sign-in is needed. Each panel exposes Sign Out even when collapsed and contains editable account fields for switching accounts when expanded. Passwords are blank for a signed-in account and cleared when the panel closes, except for credentials needed to complete pending relay provisioning; those remain masked in memory and are cleared on cancel, sign-out or successful provisioning. An already signed-in user claims the relay using the existing session and package ownership code. New accounts default to phone push enabled and email disabled even before a relay is registered; a saved opt-out is preserved. Phone permission is independent. Saving Cloud Notifications with push selected requests local OS/browser notification permission and checks delivery readiness, saves the cloud preferences, and collapses the panel on successful persistence. If permission is denied, the saved account preference remains intact and the UI explicitly reports that this phone cannot receive notifications. Turning push off in Cloud Notifications disables app-level phone alerts on the current device without revoking OS permission. The tank Alerts phone-notification toggle also saves the push preference for a signed-in account with a registered relay and assigned tanks, preserving saved email settings. Without relay coverage it remains a local-only setting. If cloud persistence fails, the local change remains effective and the UI reports the cloud setting was not saved. In the current mock, push preferences are account-wide; production must support per-device subscriptions for shared accounts.
- Account configuration backup is available even without a relay. It contains tank settings and stable sensor MACs only; no telemetry, browser device handles or alert history. The simulated cloud exposes revision-checked GET/PUT configuration endpoints. Existing different cloud settings require user confirmation before local replacement.
- The user session can configure its own relay, read its account's latest data and configure notifications.
- The relay uses a different, issued device credential for uploading observations.
  It cannot authenticate as the user or read account information. Its token is never
  derived from a public MAC address. The mock transfers this into an isolated
  virtual-device credential store on successful claim.
- The server manages a pool of independently generated, valid one-time package
  ownership codes. Codes are initially unassigned. Upon successful provisioning,
  the server atomically associates an unused code with the stable 12-hex relay
  MAC; a failed request does not consume it. Customers cannot issue new codes.
  A code authorizes its first claim, so secure BLE pairing and keeping package
  codes private are important; the MAC alone does not authenticate a device.
- Real deployment needs separate authenticated BLE provisioning, actual HTTPS,
  a database with transactional claims, password hashing, random revocable credentials,
  session expiry, throttling, account recovery, device transfer/revocation and audit
  logging. These are not implemented by the mock.

The planned administrative issuance/QR-label workflow and group-based security
are specified separately in [CLOUD-ADMIN.md](CLOUD-ADMIN.md). These endpoints
are not implemented by the in-browser mock.

## Endpoints

| Method and path | Credential | Request JSON | Success response |
| --- | --- | --- | --- |
| POST /accounts | None | username, password | 201: sessionToken, account |
| POST /sessions | None | username, password | 200: sessionToken, account |
| POST /provision | None | username, password, email (new accounts), relayId, ownershipCode | 201 (new account) or 200: sessionToken, account, claim |
| DELETE /sessions/current | User | — | 200: ok |
| POST /relay-claims | User | relayId, ownershipCode | 200: claim, account |
| GET /configuration | User | — | 200: tanks (null if never saved), revision |
| PUT /configuration | User | tanks, revision | 200: tanks, new revision (409 if revision differs) |
| PUT /relays/{relayId}/configuration | Owner | tanks (array of Tank objects) | 200: ok |
| POST /relays/{relayId}/readings | That relay | tankId, sensorMac, reading | 200: accepted (boolean) |
| GET /readings/latest | User | — | 200: readings, alertStates (objects keyed by tank ID) |
| GET /relays | User | — | 200: relays (array with relayId, lastSeen, tankIds) |
| PUT /notifications | User | enableEmail, email, enablePush | 200: alerts |
| GET /notifications/events | User | — | 200: events |

`Authorization: Bearer <sessionToken or deviceToken>` is populated according to
the credential column. User sign-out does not revoke the relay credential.
The combined provision endpoint signs in if the account already exists (correct
password required), or creates the account if it does not. Account registration
and relay claim are atomic: a rejected claim does not create an account, and an
incorrect password cannot replace an existing account. The demo pool contains
DEMO-0010, DEMO-0011, and DEMO-0012 (case-insensitive, whitespace ignored).
A valid code can be bound to any syntactically valid relay MAC only once per
simulated cloud server URL. A relay can be registered only once. Production
stores a protected digest of each unique random code and a nullable claimed MAC;
a transaction prevents concurrent use of the same code. Same-owner reattachment via
/relay-claims does not reissue an already-issued device token.

### Models

Account: `{id, url, name, alerts, relayIds}` (no password or digest).
Claim: `{relayId, deviceToken}` on a new registration;
`{relayId, alreadyOwned: true}` on same-owner reattachment.
Tank configuration example:

```json
{
  "id": "demo-fresh",
  "sensorMac": "02:00:00:00:00:01",
  "name": "Fresh Water",
  "fullMm": 30,
  "emptyMm": 330,
  "alert": {
    "enabled": true,
    "direction": "under",
    "threshold": 20,
    "confirm": 3,
    "repeatMinutes": 60,
    "hysteresis": 2
  }
}
```

The phone uploads configuration (not measured readings). The relay uploads only
observations for its assigned sensor MAC/tank ID, never configuration or an
account ID. The server looks up the account and tank calibration and evaluates
its alert state independently of phone activity.

```json
{
  "tankId": "demo-fresh",
  "sensorMac": "02:00:00:00:00:01",
  "reading": {
    "observedAt": 1797440400000,
    "packetId": 12,
    "fingerprint": "40000c",
    "distanceMm": 102,
    "batteryPct": 96,
    "temperatureC": 23.5,
    "voltageV": 3.112,
    "rssi": -48
  }
}
```

ObservedAt and lastSeen are epoch milliseconds (simulation clock in demo).
Distance is millimeters, temperature Celsius, voltage volts, RSSI dBm.
Distance may be null for an invalid measurement. Battery, temperature,
voltage and RSSI are nullable. Duplicate or older observations return
`accepted: false` without updating the latest reading/alert state.
Only the latest measurement per tank is stored/queued in the demo.
Signed-in accounts can save notification preferences before adding a relay. Opening Cloud Notifications in Live Demo refreshes saved settings from the current session unless the user has unsaved edits. Disabling email retains the notification address independently of the account recovery address. Alert preferences are `{enableEmail, email, enablePush}`; events are
`{id, tankId, kind, time, text, email, push}` and delivery is simulated. A unique event ID lets the demo present foreground mock cloud pushes once. The server owns alert state for relay-covered tanks; the phone reads it and never independently generates alerts for them. The shared alert
engine retains cooldown across cleared and re-triggered alerts.

### Errors

Every error returns JSON `{"error":{"code":"INVALID_OWNERSHIP_CODE","message":"Invalid ownership code.","field":"code"}}`. The optional field identifies the affected form control; unassigned error fields remain form-level.
400 invalid data; 401 missing or invalid credential; 403 invalid ownership
code, unauthorized relay/configuration/sensor; 404 unknown issued relay or
endpoint; 409 duplicate account or previously claimed relay;
503 cloud unavailable. Error codes are stable machine-readable identifiers.
A failed transport should retain the newest pending reading and retry until
accepted or deduplicated; a production implementation should classify permanent
4xx errors and not retry blindly. Credentials and request bodies are not logged.

## Demo test plan

1. Load Sample Sensors, then Load Sample Relay. Create account with fake data and
   the demo package code. Verify wrong code fails; correct code provisions.
2. View Demo Settings > Cloud API Simulation. Trace shows method, path and HTTP
   status only. No passwords, tokens or ownership codes are displayed.
3. Turn phone Bluetooth range off and leave relay Wi-Fi on. Fresh readings arrive
   through relay POST and phone GET requests.
4. Enable Simulate Cloud API Outage, independently of relay Wi-Fi. Requests receive
   503; with no Bluetooth, the displayed readings eventually become stale.
   Clear the simulated outage; queued latest observations are uploaded and pulled.
5. Sign out of the phone. Relay uploads continue; phone GETs stop. Sign in as
   owner; account readings and preferences return.
6. Configure an alert and verify its server-side confirmation/cooldown and
   simulated notification records. Account isolation, device-token scope,
   unassigned sensor rejection and duplicate handling have unit tests.

The actual multi-tenant cloud site, firmware networking, authenticated BLE
credential transfer, email delivery, and native push are later integrations.
The old single-household server/index.js is not this API. The demo uses a
synchronous in-memory transport for simulation timing; real clients will need
asynchronous HTTP and reconnection/retry handling. All state disappears on
demo reload. No real credentials should be entered. API v1 is a working draft
to iterate on before implementing the production server.

## Relay management extension (v0.1.43)

The executable demo extends the same versioned API. Requests are mock JSON,
never actual network requests.

| Method and path | Credential | Request | Response |
| --- | --- | --- | --- |
| POST /relays/{relayId}/health | Device | health (below) | 200: ok, command (null or id, version) |
| GET /relays | User | — | 200: each owned relay includes lastSeen, tankIds, last health report, firmware job |
| GET /firmware/relay | User | — | 200: manifest (version, notes) |
| POST /relays/{relayId}/firmware | Owner | version | 202: queued job (id, version, state, progress, message) |

Health: observedAt (epoch ms), firmwareVersion, uptimeSeconds, network (SSID,
no password), wifiConnected, wifiRssi (dBm or null), lastUpload (epoch ms or null),
queuedReadings, sensors (MAC-keyed observedAt and RSSI), and update
(state, progress 0..100, target version or null, jobId or null, message).
The service records lastCloudContact on receiving an authenticated health report,
and exposes the last report to that relay's authenticated owner. Health can be
fresh even when one or all sensors are not reporting. A stale health report is
not evidence of a live connection.

A cloud update request queues an allowed target version. The relay initiates
outbound health requests and receives its pending command in the response. The
job ID correlates subsequent progress, failure, rollback and confirmation
reports. No inbound public relay endpoint is needed. A production implementation
must verify a signed manifest, image signature, compatibility, authorization,
anti-rollback policy, idempotency, and durable command/job state; the mock has
no real firmware payload or cryptographic verification. Device credentials cannot
queue their own remote update, and other accounts cannot manage an owned relay.

Local firmware management is modeled separately (see RELAY-MANAGEMENT.md).

### Account credential validation

MyTanks and the cloud enforce 3–80 ASCII username characters (letters, digits, dot, underscore, @ or hyphen), with case-insensitive identity and no whitespace. Newly created accounts require at least eight Unicode password characters, up to 256 UTF-8 bytes. Passwords are case-sensitive and are never trimmed; longer unique passwords are recommended. These rules apply to new-account registration and relay provisioning. The real server remains authoritative.

Tank Setup offers each configured relay for readings and notifications. One available relay is selected by default for new tanks. Clearing every checkbox leaves the tank on the phone. Saving updates the tank definitions and relay assignments, retaining existing alert and delivery settings. Live Demo accepts a new ownership code for a signed-in owner or authenticates the existing username within Provision. Account email is only used for new registrations.

Provision and relay claims accept an optional alerts object. The editor sends only explicit edits. New accounts default to phone push on and email off with the account email prefilled. Existing account choices are preserved for untouched fields. The Cloud Notifications panel has a signed-out sign-in prompt and, when signed in, shows the username, URL, refresh action, saved settings and sign-out. A notification permission denial on the phone does not undo provisioning or disable the account preference.


### Staging Web Push (Cloud v0.1.24 / Tank v0.1.72)

The Live Demo signed-in account can GET /notifications/push/key (ready and publicKey), PUT /notifications/push/subscription (installationId, browser PushSubscription JSON), DELETE /notifications/push/subscription (installationId), and POST /notifications/push/test (installationId). API paths are under /api/v1 and use the account bearer, never the relay credential. Real browser push requires notification permission and the active app service worker. Emulated Demo never performs these calls. Native push is not yet implemented. Signing out unsubscribes this browser; closing the application does not. If browser permission is denied, account-wide preferences are retained and the phone can retry registration separately.
