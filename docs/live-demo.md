# Demo API deployment configurations

Both builds use the same application code. Edit only the non-secret configuration file and rebuild.

| Build | Settings | Output |
| --- | --- | --- |
| `npm run build` or `npm run build:staging` | `config/staging.json` | `dist/` (current GitHub Pages and staging APK) |
| `npm run build:production` | `config/production.json` | `dist-production/` (not published or packaged yet) |

The staging configuration uses the current Cloudflare Worker URL and has Live Demo API enabled. The production configuration reserves the planned live-cloud.troutfin.com hostname, with Live Demo API disabled. Production DNS, Worker, and D1 deployment are not yet configured. The normal device/cloud integration is also not ready for production. No production deployment is performed by these build commands.

Both configurations default to the Emulated API (https://emulated-api.invalid, never contacted). For a deployment that explicitly permits the Live Demo API, the Use Live Cloud API checkbox in Demo Settings selects the real configured Cloud endpoint; the relay provisioning URL reflects that selection and cannot be edited. A direct query parameter cannot bypass a disabled Live Demo API, and the transport independently refuses network requests. Changing a populated virtual demo restarts it after confirmation without deleting cloud records. The selected mode is recorded in the URL and remembered for the current browser tab if a reload omits the API parameter; an explicit URL mode overrides that preference. Exiting Demo clears the preference. The relay provisioning legend shows the actual selected API.

In Live Demo mode, get a one-time ownership code from Cloud Admin and choose a fictional username and unique password. Sign in to restore a staging test account after reloading. Virtual readings upload while the demo is active. Real email delivery, background push, and cloud firmware installation remain unfinished. Avoid putting passwords, API keys or any other secrets into public application configuration files.

Cloud API Mode changes the transport only. Both Emulated API and Live Cloud API use virtual hardware and virtual Wi-Fi; neither can scan physical networks or needs a Wi-Fi password. To test a network failure, enable Fail Next Simulated Wi-Fi Connection under Relay Simulation and choose a different simulated network. To test server downtime, enable Simulate Cloud API Outage. Clear the outage to restore the selected transport. Exit Demo before setting up a physical relay. Real relay Wi-Fi discovery must use the ESP32's own scan via an authenticated Bluetooth provisioning session; it is not implemented in the current relay firmware.
