# Tank Monitor v0.1.88

The Android foreground-service notification now displays the last Bluetooth reading time, rather than the number of tanks monitored. The expanded notification retains the tank name and packet diagnostics. Actual tank alerts use their existing independent notification channel. Android requires an ongoing foreground-service notification; users may manage the Tank monitoring channel independently of Tank level alerts in Android's notification settings.

The demo browser regression now targets the Demo Settings disclosure by its stable selector instead of requiring the entire heading text to omit the new Exit Demo action. No changes to sensor scanning or the alert state machine.
