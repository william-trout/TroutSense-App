# Android Cloud Push setup

The native app uses Capacitor Push Notifications 7 and Firebase Cloud Messaging HTTP v1.
The browser path continues to use Web Push; native push does not use the browser service worker.

1. Create a Firebase project for TroutSense staging and register an Android app with package ID `com.xm126.tankmonitor`.
2. Download the Android client `google-services.json`. For an automated APK build, set the **GitHub Actions secret** `FCM_ANDROID_CONFIG_JSON` to that JSON. Alternatively place the file in `android/app/google-services.json` before Gradle build. After `npx cap add android`, run `node scripts/configure-android-fcm.mjs` (reads the environment value), then `npx cap sync android`.
3. Enable the Firebase Cloud Messaging API. Create a dedicated service account with the Firebase Cloud Messaging API Admin role (or the least privilege role containing permission to send FCM messages). Generate a service account JSON key and set **Cloudflare Worker runtime secret** `FCM_SERVICE_ACCOUNT_JSON` to that JSON. Never put the service account key in GitHub source, the app or the APK.
4. Generate an independent random AES-256 key (32 bytes, base64url without padding) and set **Cloudflare Worker runtime secret** `FCM_TOKEN_KEY` to it. Keep stable across deploys; rotating it requires phones to register their tokens again.
5. Deploy the Cloud Worker including migration 0013, build and install the APK. Open Cloud Account, sign in, enable push on this phone or Save Alert Settings, and tap Send Cloud Push Test. Test in foreground, background, and after normally closing the app. Test a real alert threshold on two signed-in phones and sign-out on one. Android force-stop/OS policies may prevent delivery until the app reopens.

The client JSON identifies the Firebase app, not the private server key. No Firebase secret is printed or committed. The FCM HTTP v1 service uses short-lived OAuth access tokens and encrypted device registrations. Device registration remains per installation and supports multiple phones. iOS/APNs is not implemented yet.
