# iOS / Android relay hotspot preview (phase one)

App PWA 0.1.158 + Relay firmware 0.1.14. Test binaries only, feature/ios-relay-support.
Do not replace the installed Android APK or the normal PWA. The test PWA must be
served over HTTPS at a **separate origin** (e.g. a separate Cloudflare Pages
preview project), because browser localStorage and service-worker caches otherwise
overlap with the current PWA. The app uses the existing staging Cloud API; use a
spare physical relay and separate authorized test account to avoid disturbing
production monitoring. No sensor setup or relay-to-sensor configuration is in phase one.

## First-time test

1. Install branch firmware on the spare relay. On a newly flashed unconfigured
   unit, provision the issued label using the normal USB OWNERSHIP command.
   For an existing 0.1.13 unit with an SRP verifier but no hotspot key, after
   flashing 0.1.14 issue `HOTSPOT XXXX-XXXX` over its physical USB serial port
   at 115200 baud (replace with its actual label code). It verifies the original
   code without replacing the SRP record. This explicitly restarts into setup.
   Do not enter that code into logs or a public issue.
2. Open the isolated test PWA on Android. Open My Relays -> Add Relay by Wi-Fi.
   Enter the ownership code and show/copy the computed hotspot password.
3. In Android Wi-Fi Settings, join TroutSense-Setup-<relay MAC>, then browse to
   http://192.168.4.1/. Copy its setup challenge. Reconnect to internet Wi-Fi
   or cellular data and return to the test PWA.
4. Paste the challenge; connect to the test Cloud account (or supply an email
   to create it), then Generate Setup Package. The app verifies the challenge
   before claiming the device or issuing its scoped credential.
5. Copy the encrypted setup package; rejoin the same relay hotspot and reopen
   its local page. Paste the package, enter the target 2.4 GHz network SSID and
   password, then Connect Relay. The relay restarts to join the target network.
6. Reconnect phone to normal internet access. In the setup wizard, Check Cloud
   Contact: require fresh firmware 0.1.14 Cloud health, not an old registration.
   The relay should also appear under My Relays. Power-cycle it and confirm it
   joins its saved Wi-Fi and reports health again.
7. Test a bad network password: the relay retries then reopens its hotspot;
   start a fresh setup challenge. Then repeat on iOS Safari/PWA.

The wizard intentionally leaves existing tank assignments unchanged and a new
relay unassigned. Use Remote Relay Setup to assign existing Cloud tanks later.
The legacy Bluetooth path still exists on supported Android devices.

## Security / limitations

The new flow uses WPA2-protected setup Wi-Fi, PBKDF2-HMAC-SHA256, a boot-specific
HMAC challenge and AES-256-GCM relay-only credential envelope. The account
password is never sent to the relay. The local portal is HTTP inside the
password-protected AP; the hosted PWA and Cloud communication are HTTPS.
There are no insecure mixed-content requests, no universal AP password,
and no need for Web Bluetooth. The setup session expires after 15 minutes.
The user has to copy the challenge and encrypted package between browser and
PWA because iOS and Android isolate local HTTP networking from HTTPS PWA access.
No new long-lived account credential is stored by the setup wizard.
An unsuccessful setup may leave a Cloud registration pending; retry with a
fresh challenge. Reconfiguring an already registered relay may rotate its
device credential and interrupt readings until completion; confirm deliberately.
This is a custom onboarding flow, not a certified Matter or Wi-Fi Easy
Connect implementation. Physical Android/iOS, ESP32 Wi-Fi, power loss and
Cloud verification remain required before release.

## Factory reset (0.1.15 / PWA 0.1.159)
Blank relays advertise immediately without a previously programmed ownership code. Use USB Flasher 0.5.11, Show Factory Hotspot Password, to join its randomly protected initial AP and initialize a new Cloud-issued code in the local portal. It then restarts into the normal code-protected setup. The temporary password is independent of the previous owner. Cloud release is still required for transfers, and sensor transfer must be tested separately.

## Factory setup revision 0.1.160 / 0.1.16
No factory ownership code or USB password is required. The MAC-derived AP password is public setup convenience, not authentication. The app sends the Wi-Fi credentials inside an ephemeral ECDH/AES-GCM package. After an authenticated Wi-Fi-connected proof, the app claims the device through the existing account API and sends a second encrypted package containing the user-supplied code and relay-only token. This preview still needs production review against active local impersonation; no unique manufacturing secret is available. Existing initialized devices may reuse the released printed code using the legacy protected setup route.
