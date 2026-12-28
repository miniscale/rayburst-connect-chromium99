"""Verify the unpacked-install ZIP against the current Chromium build."""

import json
from pathlib import Path
from zipfile import ZipFile

version = json.loads(Path('package.json').read_text(encoding='utf-8'))['version']
identity = json.loads(Path('browser-identity.json').read_text(encoding='utf-8'))
root = Path('.output/chromium-mv3')
with ZipFile(f'.output/rayburst-connect-{version}-chromium-mv3.zip') as archive:
    manifest = json.loads(archive.read('manifest.json'))
    if (manifest['manifest_version'] != 3 or manifest['version'] != version
            or not manifest.get('key') or manifest['key'] != identity['chromiumPublicKey']):
        raise ValueError('Unexpected MV3 manifest, version or public key')
    files = {p.relative_to(root).as_posix() for p in root.rglob('*') if p.is_file()}
    names = [entry.filename for entry in archive.infolist() if not entry.is_dir()]
    if len(names) != len(files) or set(names) != files:
        raise ValueError('MV3 ZIP has missing, extra or duplicate files')
    for name in names:
        if archive.read(name) != (root / name).read_bytes():
            raise ValueError(f'MV3 ZIP differs from build: {name}')
    print(f'Verified Chromium MV3 ZIP {version}: {len(files)} files')
