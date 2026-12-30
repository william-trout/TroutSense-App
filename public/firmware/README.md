Regular publishing of pilot hardware-test firmware. Physical verification is still required before production rollout.

- XM126 0.1.21: source 8fce994e8bc8657710c3513aaead642ea66861f6, Actions run 52157284186, artifact 17995830889. The signed binary and original CI manifest are published together.
- Relay 0.1.28 (XIAO ESP32-S3): source d5aa38328c24a488b5448f9c16e30cb7aacd8a24, Actions run 52157287052, artifact 17994764724. The firmware.bin size (1697840) and SHA-256 (18136a1ad02dbc88069444ff06e9970efafd2d8723b4e904fc6ebe5fb7f9cc2f) match the CI flash manifest.

Keep private repo credentials and signing keys out of this directory.

- Relay 0.1.29 (XIAO ESP32-S3): source 6fe491713ee59a965060ab8fc6f66253691f10a4, Actions run 52175629899, artifact 18002306586. Firmware size 1699200 and SHA-256 44b50c3b75255413ee9a36cad6704a70c2fe97c5fd9622ea9f1e1db7fc17edaa match the CI manifest.

- XM126 0.1.22: source 09b406be47a7152e699798584aae1f4eb2256d8d, Actions run 52219413243, artifact 18018928484. Signed firmware size 331827 and SHA-256 d1a70795dedfb836c518b90ecfdf911c83727c4238ec26f5e73bc7d4f6fd1291 match the original CI manifest. Fixed 500 ms connectable advertising interval; hardware discovery latency and battery consumption remain to be measured.

- Relay 0.1.32 (XIAO ESP32-S3): source d203b8ff95378da6bdb61b9d067bde81387bb3e2, Actions run 52227256600, artifact 18021144808. Firmware size 1673952 and SHA-256 b426e82e7acd6e0049fff6639cd540242f01c7c99f065facf3df358672ee5eb3 match the original CI flash manifest. Optimized transport for pilot hardware testing.

Relay 0.1.33: built from relay commit a17dbc72f185d40cdb786bf85706722cd85792e8, CI run 52231391023, artifact 18022884563. Verified against original flash manifest: firmware.bin 1675248 bytes, SHA-256 62a1f5ed87d5053ffba016bf4a9169cbb5d8ed6f162376afeff2050a7bcb3754. Read Now completion recovery and bounded fast fixed-advertising sensor reads.

- XM126 0.1.24: source 1e6a0f672f78153c65216f4774676308bc8d4e6b, Actions run 52436929709, artifact 18108409401. Signed application size 332850 and SHA-256 ae36203e7caabd9104c94a7cfc2558155748439171c4beacb2fa60950271a07b match the original CI manifest. MCUboot header version and internal image hash verified. Two connectable events per burst, four-second quiet time, ten-second connection inactivity deadline. Pilot hardware testing pending.

- Relay 0.1.34 (XIAO ESP32-S3): source f6725303f8430aa4c5874649dc2c53591585a3e5, Actions run 52432251711, artifact 18108310696. Application firmware size 1677344 and SHA-256 3a7cf565417d6c2805ccbde06bc20871a3e78e5e3a4ec33bd207bbfd8a7c3083 match the original CI flash manifest. Sparse-advertisement connection, cancellation and disconnect cleanup; only firmware.bin is offered for OTA. Pilot hardware testing pending.

- Relay 0.1.35 (XIAO ESP32-S3): source 0ff4beef5a80c1bd59a6e61778e77e441b449b6e, Actions run 52540715744, artifact 18151344059. Application firmware size 1679488 and SHA-256 3ef3a778f4025b8bb34f4e71580435572eb4defd8ebfcef3feeedeaf56b0cf65 match the original CI flash manifest. Prioritized asynchronous Cloud authorization with active challenge keepalives and precise failure reporting; sensor watchdog remains ten seconds. Pilot hardware testing pending.

- Relay 0.1.36 (XIAO ESP32-S3): source 5c8caabd3c67990889b5520be492dbc8c58a388e, Actions run 52593011809, artifact 18175207172. Application firmware size 1679664 and SHA-256 6f5068f2a5a076c268636992fffcf867d4026d0d5a548b903a40c4eabd068828 match the original CI flash manifest. Configure full-duty 30 ms / 30 ms direct BLE connection initiation for sparse sensor advertising; no sensor power setting or timeout change. Pilot hardware testing pending.

- XM126 0.1.27: source 2f849e67508c9b5652a3c0d55dfdfc2c60beb305, Actions run 52846650112, artifact 18280388217. Signed application size 333431 and SHA-256 890ebff75e2b0d1763c15cb0934c61a1e3cf05104a085ce481b134c90557d338 match the original CI manifest. MCUboot header version and internal image hash verified. Six complete connectable events per burst, four-second quiet time, ten-second connection inactivity deadline. Pilot hardware testing pending.
