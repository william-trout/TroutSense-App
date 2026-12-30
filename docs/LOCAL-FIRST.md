# Local-first TroutSense — validation work in progress

The product has one configuration model. Initial device registration (including
ownership-code validation and issuance/release of device credentials) may use
the registration service without a customer Cloud account. An established,
linked Cloud account is the **only** reason to upload readings, settings,
health, diagnostics or notification events. Relay presence never grants
permission to report. Sign-out from account management does not itself unlink
an established account.

## Routing contract

1. If an established account is connected and the Cloud is reachable, allow
   Cloud readings and optional remote control; publish readings from the local
   source only for a linked account.
2. If there is no account, or the Cloud cannot be reached, communicate with the
   locally registered relay over Wi-Fi. The relay talks to sensors over BLE.
3. If no relay exists, an Android phone can talk to a registered sensor directly
   over BLE. iPhone uses Wi-Fi to a relay, never phone BLE.

Settings reside on the phone and relay, not in XM126 nonvolatile flash. Restore
Settings re-applies the local configuration to the sensor. Preserve the factory
MCUboot partition map and the existing firmware update compatibility gate.

## Offline sensor authorization protocol (prototype)

Registration authenticates the label/registration credential using the existing
Cloud endpoint, optionally supplying a P-256 public key. The response includes
a reusable ECDSA certificate over ASCII `TS-SENSOR-OWNER-1`, the six binary
sensor MAC bytes and the 65-byte uncompressed owner public key. No Cloud private
signing key is distributed. The phone/relay share the owner private key and
certificate over an authenticated encrypted channel (never send them in a URL).

Protocol-2/3 sensors return the existing 102-byte status plus the cached 65-byte
owner public key. GATT control kind 3 supplies owner public key + certificate;
kind 4 supplies a fresh ephemeral client public key + signature over the
existing per-session challenge. Verified ECDH and one-use command HMACs remain
unchanged. The sensor only retains the certified key in RAM; on cold boot the
controller sends its certificate again. Legacy kind 1 remains supported as a
temporary compatibility path for already Cloud-linked devices.

Important security limitation: with no persistent revocation epoch on the
sensor, deletion from the legitimate phone and relay and a factory reboot is
cooperative revocation. A deliberately retained/copied old private key and
certificate can still authenticate offline. The registration service can stop
issuing new certificates after release, but cannot invalidate a previously
issued certificate in a disconnected, stateless sensor. Do not represent this
as strong cryptographic revocation. Strong revocation would require independent
persistent storage or contacting a trusted authority.

## Current scope of this validation change

- Phone authorization protocol and model tests for a cold-boot offline session.
- Compatible optional registration-service certificate response.
- Relay credential vault and offline grant signing.
- Protected direct relay Wi-Fi hotspot with local display assignment, passive
  BTHome readings, Read Now, cancellation, and encrypted credential import.
- Local-only portal does not start the Cloud worker and needs neither Internet
  time nor a Cloud account to accept advertisements. The initial portal required an ownership-code provisioned relay; the second iteration adds service-based registration below.

This is NOT ready to publish or flash. Outstanding integration items:
- An iPhone-only first sensor registration flow, account linking/unlinking, and hardware validation of service-based relay activation.
- Automatic fallback/local access over the customer's ordinary Wi-Fi LAN,
  including when the relay also has an established Cloud account.
- Local diagnostics, firmware updates, local alerts and fully
  coordinated deletion of the phone/relay credential copies when only one device is transferred. Display removal is not
  a device release.
- Hardware exercise of simultaneous Wi-Fi/AP and BLE, memory, blocking/cancel
  behavior, reboot, battery replacement, credential deletion, and existing
  Cloud/phone paths. Do not publish the firmware catalogs from validation builds.

## Deferred removal and transfer (second validation iteration)

- `request-release` for a sensor authenticates the previous phone's
  installation credential or its owning account. It marks the original claim
  removal-pending, removes linked tank/relay jobs, and prevents new ordinary
  Cloud grants. The label remains occupied until a recipient completes reset
  and registration; the previous phone deletes its local credential only after
  the service acknowledges the request.
- A new owner presents the original label and a fresh BLE challenge. Protocol 3
  supports an ECDSA reset grant under the distinct `TS-SENSOR-RESET-1` domain
  (kind 5). Firmware restricts that session to factory reset. The phone observes
  a new boot, empty owner key and nonce, reconnects, and presents the
  registration-service HMAC transfer receipt bound to the old boot, claimant
  credential, device and pending-removal epoch. The service rotates ownership
  and signs a new offline certificate. A server cannot independently attest the
  sensor's physical reboot (no provisioned device attestation key).
- A separate relay-registration ledger binds the relay's original label
  permanently to its MAC. It uses a fresh physical setup ID and label; the
  registration credential is generated by the service and returned to the
  phone and the exact relay setup token (verified TLS). A new relay registration
  does not create a user or a relay telemetry credential. The relay stores the
  protected hotspot verifier/key, acknowledges activation and restarts in local
  monitoring mode. A pending relay release authorizes the next fresh setup
  identity to claim; the old setup token receives a reset notice if it contacts
  the registration service. If the relay is offline/local-only, the recipient
  may need to perform its physical factory reset first to obtain a fresh ID.
  Full automatic recipient-initiated relay reset is not yet implemented.
- Existing Cloud-account relay ownership uses its existing release protocol.
  Accountless registration is deliberately fenced from existing Cloud-account
  provisioning until an explicit credential-authorized link/unlink flow exists;
  do not ship the new registration feature before account linking/unlinking,
  local LAN fallback, iPhone first sensor registration and the remaining
  functionality are integrated.
- Cloud migrations 0030 and 0031 must precede the new code, and the app, relay
  and sensor firmware must be released in a compatibility-aware order. The
  firmware validation refs are NOT release builds. The no-flash limitation and
  cooperative-only offline revocation warning above still apply. A copied
  offline certificate can be replayed after a cold boot; the server blocks old
  registration credentials, but this is not the same as revocation of a copied
  offline signing key. Resetting the relay clears the sensor vault as well.

The protected relay-hosted page now queues a local Restore Settings operation with validated radar interval and empty distance. It persists settings on the relay and applies them to a registered sensor through Bluetooth. This is not yet synchronized automatically with the phone’s primary app settings.
