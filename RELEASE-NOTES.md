# APRSERJa 2026.12.05.0050

The location and directions input now accepts complete addresses, decimal coordinates,
degrees/minutes/seconds, APRS coordinates, Google Maps links and full or short Plus Codes.
Results show normalized coordinates before they are used for walking or driving directions.
Ambiguous matches require a selection, and editing the input clears the previous destination.

Coordinates and full Plus Codes work offline. Short codes use GPS or the map center unless
a locality is included. Submit **Find location** or press Enter to look up an address,
locality or shared Google Maps link online. The HTTPS Photon search endpoint is configurable
under **Online place search service**. Routing uses the loaded OpenStreetMap region and
requires connected roads near both endpoints. Search progress and errors appear in the app.

This version also includes local POS overlays and the shared APRS core changes already on main.

Validation: 16 Android JVM tests passed, including live postal-address and shared-link
lookups; the search-state and OSM routing integration checks passed; debug and release APK
builds and Android lint passed. The Android emulator previously confirmed coordinate
normalization and setting a route origin.

## Publication status

The release APK must be signed with the original APRSERJa release key before publication.
An unsigned APK cannot update an existing installation. Do not uninstall the existing app
to work around a signature mismatch. Keep this release as a draft until signing is restored.
