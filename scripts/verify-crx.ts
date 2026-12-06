import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { verifyCrx } from './crx-format';

const expectedId = process.env.CRX_EXPECTED_ID;
if (!expectedId) throw new Error('CRX_EXPECTED_ID is required');
const crx = readFileSync('.output/crx-stage.crx');
const checked = verifyCrx(crx, expectedId);
// Python independently checks ZIP CRCs and compares every payload with the staged build.
execFileSync(
  process.env.PYTHON ?? 'python3',
  [
    '-c',
    `
import io, json, pathlib, sys, zipfile
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as archive:
    assert archive.testzip() is None
    root = pathlib.Path('.output/crx-stage')
    files = {p.relative_to(root).as_posix() for p in root.rglob('*') if p.is_file()}
    assert {n for n in archive.namelist() if not n.endswith('/')} == files
    for name in files:
        assert archive.read(name) == (root / name).read_bytes(), name
    manifest = json.loads(archive.read('manifest.json'))
    assert manifest['minimum_chrome_version'] == '99'
    assert manifest['manifest_version'] == 3
`,
  ],
  { input: checked.zip, stdio: ['pipe', 'inherit', 'inherit'] },
);
const pkg: unknown = JSON.parse(readFileSync('package.json', 'utf8'));
if (
  !pkg ||
  typeof pkg !== 'object' ||
  !('version' in pkg) ||
  typeof pkg.version !== 'string' ||
  !/^[0-9A-Za-z.-]+$/.test(pkg.version)
)
  throw new Error('Invalid package version');
const directory = '.output/chromium99-packages';
mkdirSync(directory, { recursive: true });
const basename = `${directory}/rayburst-connect-${pkg.version}-chromium99`;
writeFileSync(`${basename}.crx`, crx);
writeFileSync(`${basename}.zip`, checked.zip);
writeFileSync(
  `${basename}.json`,
  JSON.stringify(
    {
      version: pkg.version,
      extensionId: checked.extensionId,
      sha256: checked.sha256,
      sourceCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
      upstreamRevision: readFileSync('.github/upstream-revision', 'utf8').trim(),
    },
    null,
    2,
  ) + '\n',
);
console.log(`Verified CRX3: ${checked.extensionId} (${checked.sha256})`);
