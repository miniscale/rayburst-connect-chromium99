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
pnpm exec wxt zip -b chromium
```

The archive test invokes `python3` by default. On Windows, set the `PYTHON` environment variable to a working Python executable before running tests.

The local build intentionally does not use `--mode store`: it retains the existing public extension key for native-host identity. No private signing key is included. Do not run the release scripts or submit this derivative to a store as part of local installation.

## Local installation and acceptance

1. Extract the extension ZIP to a permanent directory. The directory selected for loading must contain manifest.json directly.
2. Open the browser's extension management page, enable developer mode and use Load unpacked. Keep an exported backup of existing extension settings before replacing an installation with the same identity.
3. Open options, enter the desktop port and API key, use Test Connection, then Save. Confirm the saved-state indicator before closing.
4. Reopen options immediately, and once more after a browser restart, to check persistence.
5. Send one ordinary download to the desktop and confirm the handoff. Test media discovery separately with a page refresh.

The source archive omits dependencies, generated build files, Git metadata and credential configuration. Install dependencies locally to rebuild it. The version remains 2.2.3 so this derivative is distinguished by its Chromium 99 artifact name and this document.
