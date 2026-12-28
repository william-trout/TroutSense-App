# TroutSense Tank Monitor — Quick Start and User Guide
**Pilot testing.** This guide describes the current relay-first setup workflow. The iPhone/iPad PWA still needs physical-device validation.

## Before you buy: check your phone

**iPhone or iPad using the web app: a TroutSense Relay is required.** Safari and the iOS home-screen web app (PWA) do not directly use Bluetooth to scan or configure TroutSense sensors. With the current firmware, the Relay performs those operations on the phone’s behalf. The Relay is an additional hardware purchase if the RV does not already have one. You do not need a separate Relay for each phone: one working Relay can serve multiple phones and tanks on the same Cloud account, subject to Bluetooth range and capacity.

| Capability | Android native app* | iPhone/iPad PWA with Relay | Future native iOS app* |
| --- | --- | --- | --- |
| Read nearby sensors directly by Bluetooth | Yes | No | Planned |
| View Relay readings through Cloud | Yes | Yes | Planned |
| Receive remote push or email alerts through Cloud | Yes, with Relay | Yes, with Relay | Planned, with Relay |
| Change saved tank calibration and alert settings | Yes | Yes for Cloud-registered tanks | Planned |
| Set up sensors, run diagnostics, or update sensor firmware | Yes (direct BLE or Relay) | Yes, through Relay | Planned |
| Relay required for unattended monitoring away from RV | Yes | Yes | Yes |

*Native Android BLE and firmware capabilities require hardware validation. Native iOS is not released. Android native push requires Firebase configuration and testing. Browser Bluetooth on Android is experimental and not a substitute for the native app in the supported installation workflow.*

A Relay needs continuous USB power, Bluetooth range of the sensors, and an Internet-connected Wi-Fi network for remote readings and Cloud alerts. On an iPhone PWA, loss of Relay communication or Internet access means new readings cannot be obtained directly from the sensors. Always check the last reading timestamp.

### Important: initial setup and maintenance on iPhone

Set up the Relay first using its Wi-Fi captive portal, then register it with your Cloud account. The PWA can discover and claim sensors and perform supported sensor operations through the registered Relay. No Android phone or phone Bluetooth is required for this relay-based setup. Use the current firmware and keep the relay online during sensor operations. The end-to-end iPhone workflow is ready for pilot testing, not yet independently validated on iOS hardware.

Once the Relay and tank definitions are registered with the Cloud account, another iPhone can sign in and view and manage those Cloud settings without claiming sensors again. A second household member signs into the same account instead of buying or claiming another Relay.

## Set up the Relay first (required on iOS)

1. Install Tank Monitor; on iPhone/iPad, open it in Safari and add it to the Home Screen.
2. Power the Relay from a continuous USB power source, within range of the sensors and your internet-connected Wi-Fi router.
3. In your phone's Wi-Fi settings, join the network beginning with `TroutSense-Setup-`. The local Wi-Fi setup page (captive portal) should open automatically. If it does not, open `http://192.168.4.1/` in your browser. Choose your normal Wi-Fi network (search if needed), enter its password and tap **Connect to Wi-Fi**. Use 2.4 GHz Wi-Fi for the current ESP32-S3 Relay. When **Wi-Fi connected** appears, tap **Done**, then rejoin your normal Wi-Fi.
4. Open Tank Monitor → **My Relays → Add Relay**. Create or sign in to your Cloud account, choose **Find Relays** (or **Connect to Cloud & Find Relays**), select the Relay, enter its printed Ownership Code, and tap **Claim Relay**. Wait for confirmation; claim within ten minutes of the Relay connecting to Wi-Fi.
5. Open **My Relays → Health** and confirm the Relay is online.

## Set up tank monitoring

1. Drain the tank before installing and calibrating its sensor. Measure the empty distance from the sensor face to the bottom and full distance from the sensor face to the highest usable liquid level.
2. With a registered Relay, sign in to its Cloud account and open **Nearby Devices → Search Nearby Sensors**. Android without a Relay uses **Start Bluetooth Scan** with the phone nearby.
3. Select **Set Up Tank** beside the sensor's MAC address. Enter its printed Ownership Code, tank name, and full and empty distances. Select **Claim Sensor** through the Relay, or **Save** for direct Bluetooth. Confirm the tank and relay assignment, and verify a fresh **Read Now** measurement before permanently fastening the sensor.
4. Set thresholds under tank **Alerts**. In Cloud Notifications, enable phone push and/or alert email. Test phone notifications and confirm a real threshold-crossing alert during setup.

For Android without a Relay, direct BLE monitoring is available when the supported phone is nearby and the app can receive readings. Do not rely on this for unattended alerts away from the RV.

## Install the iPhone web app

1. Open the HTTPS Tank Monitor website in Safari.
2. Tap Share, then Add to Home Screen.
3. Launch Tank Monitor from its new home-screen icon.
4. For a new installation, follow the Relay setup steps above, then add your sensors. For an existing installation, sign in to the Cloud account already associated with your RV's Relay.
5. Confirm My Tanks and My Relays show the registered equipment and current readings.
6. Under Cloud Notifications, enable push, allow notification permission when prompted, and send a Cloud Push Test. Home-screen web push requires iOS/iPadOS 16.4 or later. If push is unavailable or unwanted, use confirmed email alerts instead.

The iPhone home-screen app is a PWA, not a native App Store app. There is no Apple developer subscription required to install the PWA. Cloud settings are shared by the household; notification permission and registration are specific to each phone.

## Troubleshooting

- **No readings on iPhone:** Verify the Relay is powered, online, assigned to the correct tanks, and within Bluetooth range. Sign in to the correct Cloud account. The iPhone PWA cannot scan the sensor as a fallback.
- **Need diagnostics or sensor firmware updates:** Sign in to the relay's Cloud account and keep the relay powered, online, and within Bluetooth range of the sensor. Use Tank Setup for supported relay-based diagnostics and firmware updates.
- **Relay not found during setup:** Confirm that the phone has left the setup hotspot and rejoined the same normal Wi-Fi as the Relay. Power-cycle the unclaimed Relay to renew its claim window if needed.
- **No push notifications:** Check that the PWA was launched from the Home Screen, verify notification permission and account preferences, and try the Cloud Push Test. Use confirmed email alerts as a backup.

Platform references: [Web Bluetooth compatibility](https://developer.mozilla.org/en-US/docs/Web/API/Web_Bluetooth_API), [Apple/WebKit Home Screen Web Push](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).
