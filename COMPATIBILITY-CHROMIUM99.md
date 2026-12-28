# Chromium 99 compatibility build

This local derivative of Rayburst Connect 2.2.3 targets Chromium 99.0.4844.84. It retains Manifest V3. The original source directory is unchanged. This is a local testing build, not an upstream release or an MV2 conversion.

## Changes

- Set the manifest minimum to Chromium 99 and compile JavaScript and CSS for that target.
- Replace the newer download UI API and permission with download shelf control.
- Skip partitioned-cookie lookup when its API is absent; ordinary-cookie forwarding remains available.
- Open the media page in a tab instead of a Chromium side panel. Omit the unsupported content-script origin fallback option.
- Hide automatic popup opening when the browser lacks its API. The toolbar popup can still be opened manually.
- Provide the abort helpers used by the HTTP client when the browser lacks them, and replace newer reverse-array search calls.
- Use bounded worker memory when native session storage is absent. Private media URLs, request context and keys are never moved into persistent local storage as a fallback.

## Intentional limits on Chromium 99

Deep search, cache capture, recording and automatic media processing are disabled. These paths depend on newer injection/session capabilities. The UI explains the limit in every supported locale. Passive network/page discovery and ordinary download handoff remain implemented.

Media discoveries and pending media queues can disappear when the service worker stops or the extension/browser restarts. Open pages may need a refresh to discover resources again. Saved connection settings continue to use the existing persistent, schema-validated local storage. Settings remain staged: use Save before closing options; Test Connection does not save them.

The standard Chromium 99 feature set is the target. A vendor browser may implement a different extension subset. Compilation and unit tests do not establish actual Huawei browser compatibility, desktop handoff success, or that the previously reported settings loss has been fixed. Those require testing in the user's browser and desktop application.

## Build and checks

Use the Node and pnpm versions required by package.json, then run:

```sh
pnpm install --frozen-lockfile
pnpm compile
pnpm test --maxWorkers=2
pnpm lint
pnpm lint:i18n
pnpm format:check
pnpm exec wxt zip -b chromium --mv3
node --import tsx scripts/check-chromium99.ts
python3 .github/scripts/check-mv3.py
```

The archive test invokes `python3` by default. On Windows, set the `PYTHON` environment variable to a working Python executable before running tests.

The local build intentionally does not use `--mode store`: it retains the existing public extension key for native-host identity. No private signing key is included. Do not run the release scripts or submit this derivative to a store as part of local installation.

## Automated packaging and upstream updates

The `Chromium 99 CRX` workflow runs on pushes to master, manually from Actions, and daily at 20:23 UTC (04:23 China time the following day). Scheduled runs and manual runs with `sync_upstream` enabled compare upstream main with `.github/upstream-revision`. The initial checkpoint was verified against the original supplied source.

Git applies the upstream delta using three-way conflict detection. This derivative owns `.github`, so upstream automation is excluded. A conflict stops the run without pushing changes or advancing the checkpoint. Clean updates must pass compilation, tests, lint, translation and media-contract checks, formatting, a production build and Chromium 99 manifest/target checks before being committed and pushed. A concurrent change on master causes a normal non-fast-forward push failure; the workflow never force-pushes. Passing these checks does not prove every new upstream feature works on Chromium 99.

On the same runner, tests run alongside static checks after the frozen dependency install. Both must pass before packaging. The workflow reuses the existing pnpm store cache; it does not cache build outputs or split packaging across runners.

Successful runs publish a GitHub prerelease with the packages and SHA256SUMS.txt directly. Packages are not duplicated in Actions artifact storage, so an exhausted Actions artifact quota does not block release publication. Tags use `chromium99-v{version}-build.{run_number}.{run_attempt}` and point to the exact built commit, including a verified upstream merge when applicable. Separate run attempts never overwrite an existing release. Release notes compare against the previous published compatibility build, including prereleases: they list local commits and expand upstream checkpoint changes into the actual upstream commits, with full comparison links. Same-source rebuilds explicitly report no new commits. Chinese headings and explanations accompany original commit titles. Missing or incomplete change history stops publication instead of producing empty notes. Notes also record the source commit, upstream checkpoint, workflow run and signing status. Release assets remain available independently of Actions artifact retention. To enable signed CRX output with the same identity as the previously supplied CRX, create a repository Actions secret named `CRX_PRIVATE_KEY` containing the existing signing PEM. Do not commit the key. The pinned extension ID is `deogpdgakaaahglhiijkllkbcjjledkd`. If the secret is absent, the workflow warns and uploads the validated unsigned ZIP instead; upstream synchronization still works. A wrong key fails CRX verification rather than silently changing the identity.

Chrome creates the Manifest V3 CRX3 package. Verification checks its developer signature, pinned ID, ZIP CRCs and every file against the staged build. The prerelease includes `*-chromium-mv3.crx` and the legacy `*-chromium99.crx` as byte-identical copies of that verified package. Both names are included in `SHA256SUMS.txt`; no second build or signing step is needed. This does not configure automatic installation or browser updates. The workflow does not publish to extension stores or run upstream release automation.

## Local installation and acceptance

1. Extract `*-chromium-mv3.zip` to a permanent directory. This attachment retains the manifest public key and is available with or without CRX signing. The separate `*-chromium99.zip` is the CRX payload without that key. The directory selected for loading must contain manifest.json directly.
2. Open the browser's extension management page, enable developer mode and use Load unpacked. Keep an exported backup of existing extension settings before replacing an installation with the same identity.
3. Open options, enter the desktop port and API key, use Test Connection, then Save. Confirm the saved-state indicator before closing.
4. Reopen options immediately, and once more after a browser restart, to check persistence.
5. Send one ordinary download to the desktop and confirm the handoff. Test media discovery separately with a page refresh.

The source archive omits dependencies, generated build files, Git metadata and credential configuration. Install dependencies locally to rebuild it. The version remains 2.2.3 so this derivative is distinguished by its Chromium 99 artifact name and this document.
