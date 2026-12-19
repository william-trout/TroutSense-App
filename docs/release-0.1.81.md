# Tank Monitor v0.1.81

Android builds now produce a signed release APK and AAB using repository Actions secrets. Both artifacts are verified against the release certificate; missing signing secrets fail the Android job rather than generating an unsigned or debug artifact. The web build and Android manifest still use the package version. The existing staging deployment profile is unchanged; the AAB is not yet a production Play Store release. Existing debug installs may need to be uninstalled once before installing the release APK; preserve any local settings first.
