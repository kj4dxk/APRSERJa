# APRSERJa

Android APRS station map, two-way messaging and offline regional navigation.

**Android · [Download APRSERJa.apk](https://github.com/kj4dxk/APRSERJa/releases/latest/download/APRSERJa.apk)** · [Latest release and checksum](https://github.com/kj4dxk/APRSERJa/releases/latest)

[Windows · APRSERJ64](https://github.com/kj4dxk/APRSERJ64) · [iPhone, iPad, and Mac · APRSERJi](https://github.com/jpwatters/APRSERJi) · [JP Watters' signed and notarized macOS releases](https://github.com/kc9kko/APRSERJi-MacOS/releases)

Requires Android 8 or later. The renamed app uses package `org.aprserja.mobile` and installs separately from the previous Android app; enter your credentials again. Existing app data is not deleted. Install the APK and open the APRS-IS connection panel. Enter your callsign and use the receive-only passcode `-1` to watch stations within 100 km of the map center. Sending over APRS-IS requires a verified login. A transmit-enabled TNC can send messages without an APRS-IS login. Numbered messages are stored locally and retried after reconnecting with the same callsign.

## Field map controls

Open **Menu → Map and field settings** to save the current center and zoom as home, return there, or select it as your startup view. The crosshair reports the center coordinates and Maidenhead locator. Enable grid lines, enlarge station symbols, or show the GPS locator with UTC. Search accepts four-, six- and eight-character Maidenhead locators offline.

Tap a callsign for its symbol, last receive source, and distance and true bearing from a current GPS fix. **Menu → Local POS overlay → Show imported overlay** toggles visibility and retains the imported points.

Save and switch between named online raster tile sources using either {z}/{x}/{y} or %z/%x/%y placeholders in the path or query string. Enter the provider’s attribution. HTTP is supported for operator-configured local or amateur-network servers. Offline areas use the project tile server.

## Radio TNC connections

Enter your RF callsign above the connection panels and open **Radio TNC connection**. Choose a connection and protocol, select the device or enter its network address, then select **Connect TNC**. One APRS-IS session and one TNC session can run together. Receive-only is the default. Enable RF transmit when you want to send messages and acknowledgments. For the same callsign, pending messages prefer a transmit-enabled TNC and use verified APRS-IS when RF is unavailable. Incoming numbered messages are acknowledged on their receive transport when it permits transmission. Leave the digipeater path blank for direct operation, or enter a comma-separated path for your area.

| Setup | Select in APRSERJa |
| --- | --- |
| USB KISS TNCs and serial adapters, including Raspberry Pi Pico TNCs configured for KISS and NinoTNC | **USB serial → KISS**. Use a USB host/OTG data cable, refresh the device list, and match the TNC baud rate (57600 for NinoTNC). Serial uses 8N1. |
| Serial Profile TNCs and radios | Pair in Android Settings, then select **Bluetooth Classic → KISS** and refresh. Put the radio in external KISS mode where applicable. |
| Mobilinkd TNC3/TNC4, BLE KISS radios such as the BTECH UV-PRO, and ESP32 firmware advertising BLE KISS or Nordic UART | Enable the device's KISS service, then select **Bluetooth LE → KISS** and refresh. Android prompts for Nearby devices on Android 12 and up, and for location on earlier versions. |
| Dire Wolf on a Raspberry Pi or computer, including DigiPi or a setup with a USB sound card or AIOC | Configure the audio modem and PTT in Dire Wolf. Connect using **TCP → KISS** to the modem host, normally port 8001. Use **TCP → AGWPE**, normally port 8000, for an endpoint that exposes raw AGW frames. |
| ESP32 or other firmware providing raw TNC2 text | Select **TNC2 text** with the advertised serial or TCP link. Enable transmit only if that firmware accepts outbound TNC2 packets. |

The compatibility table describes available protocol paths. Radio mode, audio, PTT, and firmware configuration use the corresponding device or modem tools. APRSERJa connects to a software modem over its TNC interface. Direct phone audio modulation and vendor firmware updates are outside this build.

[BLE KISS specification](https://github.com/hessu/aprs-specs/blob/master/BLE-KISS-API.md) · [Mobilinkd firmware and guides](https://www.mobilinkd.com/downloads/) · [Dire Wolf configuration](https://github.com/wb2osz/direwolf/blob/master/conf/generic.conf) · [ESP32 KISS firmware](https://github.com/sh123/esp32_loraprs) · [Raspberry Pi Pico TNC](https://github.com/amedes/pico_tnc) · [NinoTNC](https://tarpn.net/t/nino-tnc/n9600a/n9600a_operation_new.html) · [DigiPi](https://digipi.org/) · [BTECH UV-PRO firmware](https://baofengtech.com/uv-pro-firmware-changelog/) · [AIOC](https://github.com/skuep/AIOC) · [USB Serial for Android](https://github.com/mik3y/usb-serial-for-android)

### Mobile radio operation

Open a local or previously imported OSM region and select **Start GPS**. GPS, the map, GPX recording, and the TNC work without cellular service. GPS and the TNC continue while the screen is off through a foreground service. Use the app controls or the ongoing notification to stop the session. After Android stops the process, reopen the app and explicitly start the radio and GPS. A network TNC still needs its local Wi-Fi or hotspot. GPX recording defaults to on. **Export latest GPX** saves a copy through the Android file picker.

A dropped TNC connection retries with a delay increasing from one second to one minute. Disconnect cancels retries. To transmit position reports, enable RF transmit, choose **GeniusBeaconing** or **SmartBeaconing**, and start GPS. GeniusBeaconing uses the shared interval, distance, heading, and forecast-error policy. SmartBeaconing uses speed-dependent intervals and corner triggers.

Rig diagnostics identifies the protocol and radio channel, counts received packets and successful writes per connection, and discovers advertised KISS services on the local network. Select a result to fill the connection fields. **Read Mobilinkd audio and PTT settings** requests TX audio gain and PTT style from compatible KISS firmware. A returned setting identifies configuration. An acknowledged RF message tests the round trip through the radio.

## Map, stations and navigation

The map opens with GPS tracking enabled. Allow precise location when Android asks. On first launch, enter your callsign, choose an SSID, and enter your APRS-IS passcode or select Receive only. Choose Use map offline to skip sign-in. Saved credentials reconnect on the next cold start. The top strip shows GPS and APRS-IS status. Search is the first control in **Menu** and disappears when the panel closes. Use **Stations**, **Chats** and **Menu** along the bottom. Close a panel with **×**, **Map** or Android Back. The map controls zoom and center on your location. The map can use online OpenStreetMap tiles, saved project raster tiles, and roads from the bundled Boston region or an imported OSM XML extract under 20 MB.

Search for addresses, coordinates, Plus Codes or shared Google Maps links, choose a result, and select **Directions**. You can also tap empty map space to drop a pin. A result card can set an explicit starting point with **Use as start**. Otherwise **From** uses your current location. Choose **Drive** or **Walk** to preview a connected route. Both endpoints need coverage in the loaded road region. Address and shared-link lookups can require Internet. Coordinates and full Plus Codes work offline.

**Start guidance** starts GPS tracking if needed, using the existing recording and beacon preferences. The next maneuver and remaining distance stay on the map. Use the trip bar for **Overview**, **Mute**, or **End route**. Driving respects supported access, one-way streets, and node-based turn restrictions. Guidance can recalculate after repeated off-route fixes. Traffic, lanes, and conditional and via-way restrictions are outside this router. Keep the app open for voice guidance. Rotation preserves the live trip; after a process restart use **Resume guidance**.

### APRS stations and conversations

Tap a station or select one under **Stations → Station details**. Choose **Follow**, **Co-follow**, **Message**, or **Directions** to its reported position. Check the last-heard time for moving stations. A pan pauses station follow; tap the resume control to rejoin it. The **Stations** panel offers automatic, selected-only and all-callsign labels.

**Messages** lists direct and ANSRVR conversations with the latest message and unread count. Incoming bubbles show the sender and time. With Android notifications enabled, each conversation gets its own alert with a message preview. Tap it to open the conversation. **Message notifications** controls this channel independently of the ongoing background GPS notification. During guidance, tap the trip bar to return to the route. **Menu** contains GPS, radio, APRS-IS, beaconing, imports and updates.

### Offline maps

Under **Menu → Offline maps**, tap or pan to center the outline. Choose a custom frame, a five-mile neighborhood (zooms 10–15), or a 200-mile region (zooms 0–16). Adjust the zoom levels and name the area. The estimate shows existing tiles, missing tiles and estimated transfer size; downloads skip tiles already saved. **View & verify** returns to a named area and checks the original selection on disk. **Fill missing tiles** resumes partial downloads. Removing an area preserves tiles shared with other named areas. The visible-area planner and center-first download order use the shared APRS core.

Raster imagery and routable road data are separate. Turn off **Online map tiles** to inspect saved imagery; if an online tile fails, the map also tries its saved copy. **Import routing region (.osm)** supplies roads for search and directions. Route previews identify a named area containing the route when one is available.

## Build and test

Clone with `--recurse-submodules` or run `git submodule update --init`. Use JDK 17, Android SDK 36 and the included Gradle wrapper. Run `./gradlew assembleDebug assembleRelease bundleRelease`. For a release, set version.txt to a new America/New_York timestamp in YYYY.MM.DD.HHmm format and use the same Git tag. The public APK uses a release signing key.

Run `./gradlew testDebugUnitTest` and `node scripts/test-location-input.cjs` for location parsing, geocoder response and search-state tests. Set `APRSERJA_LIVE_LOCATION_TEST=1` when running the Gradle test task to also check a public postal address and a public Google Maps shared link.

The debug build includes emulator smoke tests for shared APRS-IS reception, two-way chat, legacy outbox import, recovery after force-stop, receive-only login, offline routing and GPS. The TNC smoke tests cover simulated KISS, raw AGWPE, and TNC2 endpoints, including reception with RF transmit disabled.

## Credits and licenses

New application code uses the GNU Affero General Public License v3. See [LICENSE](LICENSE). The project follows the license choice of [APRSISMO](https://github.com/APRSFoundation/APRSISMO). Android owns the map and routing interface and uses [aprs-core](https://github.com/kj4dxk/aprs-core) for APRS-IS, packet decoding and durable chats. The app imports the existing history and outbox for this app installation on first launch after updating.

The bundled Boston map data is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The original XML is included in the source and APK.

## Local POS overlays and updates

Open **Local POS overlay → Import .pos file** to select an APRS position file. Names, symbols, channel overlays and descriptions remain local; they are never transmitted. Select **Show location** to center on an entry, or **Clear overlay** to remove it. The imported overlay survives restarts.

Open **Menu → Check for updates** to check the public GitHub release. Tap **Download**, then **Install**. APRSERJa checks the APK checksum, package, version and signing certificate before opening Android’s installer. On the first update, Android may ask you to allow installs from APRSERJa. Confirm the update to keep your settings, chats and downloaded maps.

APRS artwork comes from the pinned `shared/aprs-core/assets/aprs-symbols` tables.
The build generates the WebView assets from that directory; edit the canonical
SVGs in aprs-core rather than adding application copies. See the core's
`SHARED-ARTWORK.md` for provenance, regeneration and integrity checks.

Plus Code decoding uses Google Open Location Code 1.0.4, licensed under Apache 2.0; the license is bundled in `src/main/assets/licenses/open-location-code.txt`.
