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

Protocol-2 sensors return the existing 102-byte status plus the cached 65-byte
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
  time nor a Cloud account to accept advertisements. The portal initially
  targets an ownership-code provisioned relay.

This is NOT ready to publish or flash. Outstanding integration items:
- Accountless relay activation/claim without programming the label code using
  USB, and an iPhone-only first sensor registration flow.
- Automatic fallback/local access over the customer's ordinary Wi-Fi LAN,
  including when the relay also has an established Cloud account.
- Local Restore Settings, diagnostics, firmware updates, local alerts and fully
  coordinated removal/reset of both credential copies. Display removal is not
  a device release.
- Hardware exercise of simultaneous Wi-Fi/AP and BLE, memory, blocking/cancel
  behavior, reboot, battery replacement, credential deletion, and existing
  Cloud/phone paths. Do not publish the firmware catalogs from validation builds.
