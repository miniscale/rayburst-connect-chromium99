#!/usr/bin/env bash
set -euo pipefail

# Both lanes read the prepared source. Packaging starts only if both pass.
pnpm test --maxWorkers=2 &
test_pid=$!

(
  pnpm compile
  pnpm lint
  pnpm lint:i18n
  pnpm media:contract:check
  pnpm format:check
) &
checks_pid=$!

# Collect both results even if one lane fails; a background failure is not
# reflected in the launching shell's status without an explicit wait.
status=0
if ! wait "$test_pid"; then
  echo 'Chromium 99 tests failed.' >&2
  status=1
fi
if ! wait "$checks_pid"; then
  echo 'Chromium 99 static checks failed.' >&2
  status=1
fi
exit "$status"
