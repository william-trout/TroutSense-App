# TroutSense Tank Monitor — Quick Start and User Guide
**Draft for pilot testing.** Physical relay provisioning, production services, native iOS and hardware compatibility are not yet release-validated. This guide describes intended product operation and must be verified before customer distribution.

## Before you buy: check your phone

**iPhone or iPad using the web app: a TroutSense Relay is required.** Safari and the iOS home-screen web app (PWA) cannot directly scan, pair with, or configure TroutSense Bluetooth sensors. The Relay is an additional hardware purchase if the RV does not already have one. You do not need a separate Relay for each phone: one working Relay can serve multiple phones and tanks on the same Cloud account, subject to Bluetooth range and capacity.

| Capability | Android native app* | iPhone/iPad PWA with Relay | Future native iOS app* |
| --- | --- | --- | --- |
| Read nearby sensors directly by Bluetooth | Yes | No | Planned |
| View Relay readings through Cloud | Yes | Yes | Planned |
| Receive remote push or email alerts through Cloud | Yes, with Relay | Yes, with Relay | Planned, with Relay |
| Change saved tank calibration and alert settings | Yes | Yes for Cloud-registered tanks | Planned |
| Pair, run local sensor diagnostics, or flash sensor firmware over Bluetooth | Yes | No | Planned |
| Relay required for unattended monitoring away from RV | Yes | Yes | Yes |

*Native Android BLE and firmware capabilities require hardware validation. Native iOS is not released. Android native push requires Firebase configuration and testing. Browser Bluetooth on Android is experimental and not a substitute for the native app in the supported installation workflow.*

A Relay needs continuous USB power, Bluetooth range of the sensors, and an Internet-connected Wi-Fi network for remote readings and Cloud alerts. On an iPhone PWA, loss of Relay communication or Internet access means new readings cannot be obtained directly from the sensors. Always check the last reading timestamp.

### Important: initial setup and maintenance on iPhone

Until a supported relay-mediated setup and sensor maintenance workflow has been implemented and tested, an iPhone-only household will also need access to a compatible Android phone with the native Tank Monitor app to initially provision the hardware and perform Bluetooth-only diagnostics and sensor firmware updates. Purchasing a Relay does not itself give Safari Bluetooth access. Do not promise an iPhone-only installation until this is verified.

Once hardware is provisioned and tank definitions are saved to the Cloud account, the iPhone can sign in and view and manage those Cloud settings without pairing sensors again. A second household member signs into the same account instead of buying or claiming another Relay.

## Set up tank monitoring

1. Drain the tank before installing and calibrating its sensor. The first valid reading with the tank empty establishes the maximum distance; confirm this reading and the full-distance setting.
2. Use a supported Bluetooth-capable app to discover the sensor and create the tank. Give it a recognizable name and choose the alert threshold and direction.
3. If using a Relay, install it within Bluetooth range of your sensors, connect it to power and Wi-Fi, provision the Relay to your Cloud account, and assign the tanks. Confirm current readings appear in the Cloud before leaving the RV.
4. In Cloud Notifications, enable phone push and/or alert email. Push is the default; email is optional and its destination must be confirmed. Test phone notifications and confirm a real threshold-crossing alert during setup.

For Android without a Relay, direct BLE monitoring is available when the supported phone is nearby and the app can receive readings. Do not rely on this for unattended alerts away from the RV.

## Install the iPhone web app

1. Open the HTTPS Tank Monitor website in Safari.
2. Tap Share, then Add to Home Screen.
3. Launch Tank Monitor from its new home-screen icon.
4. Open Cloud Account and sign in to the account already associated with your RV's Relay.
5. Confirm My Tanks and My Relays show the registered equipment and current readings.
6. Under Cloud Notifications, enable push, allow notification permission when prompted, and send a Cloud Push Test. Home-screen web push requires iOS/iPadOS 16.4 or later. If push is unavailable or unwanted, use confirmed email alerts instead.

The iPhone home-screen app is a PWA, not a native App Store app. There is no Apple developer subscription required to install the PWA. Cloud settings are shared by the household; notification permission and registration are specific to each phone.

## Troubleshooting

- **No readings on iPhone:** Verify the Relay is powered, online, assigned to the correct tanks, and within Bluetooth range. Sign in to the correct Cloud account. The iPhone PWA cannot scan the sensor as a fallback.
- **Need local diagnostics or sensor firmware updates:** Use a supported native Android device near the sensor until native iOS or a verified relay-based maintenance path is available.
- **No push notifications:** Check that the PWA was launched from the Home Screen, verify notification permission and account preferences, and try the Cloud Push Test. Use confirmed email alerts as a backup.

Platform references: [Web Bluetooth compatibility](https://developer.mozilla.org/en-US/docs/Web/API/Web_Bluetooth_API), [Apple/WebKit Home Screen Web Push](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).
