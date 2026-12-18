"""Verify that the APK contains the canonical core SVGs exactly once."""
import hashlib
import json
from pathlib import Path
import sys
import zipfile

root = Path(__file__).resolve().parents[1] / 'shared/aprs-core/assets/aprs-symbols'
expected = json.loads((root / 'manifest.json').read_text())['symbols']
with zipfile.ZipFile(sys.argv[1]) as apk:
    paths = apk.namelist()
    actual = {p.removeprefix('assets/aprs-symbols/') for p in paths if p.startswith('assets/aprs-symbols/') and p.endswith('.svg')}
    assert actual == set(expected), 'Missing or extra APK symbol assets'
    for name, hashes in expected.items():
        path = 'assets/aprs-symbols/' + name
        assert paths.count(path) == 1, path
        svg = apk.read(path).replace(b'\r\n', b'\n')
        assert hashlib.sha256(svg).hexdigest() == hashes['svg_sha256'], name
print('APK contains all 188 canonical core SVG symbols exactly once')
