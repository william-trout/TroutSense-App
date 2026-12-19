# Tank Monitor v0.1.83

Direct Android alerts now use one shared native evaluator for foreground and background BLE readings. Duplicate packets cannot satisfy the confirmation count twice, and notification cooldown starts only after Android accepts an alert. The test notification uses the actual tank alert channel. Background sensor matching accepts the Bluetooth device address when the advertised name is absent. The v0.1.82 popup and text-action changes are included; both modal regression suites are retained. Signed APK and AAB use the existing release key.
