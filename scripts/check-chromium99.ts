import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { z } from 'zod';

const manifest = z
  .object({
    manifest_version: z.literal(3),
    minimum_chrome_version: z.literal('99'),
    permissions: z.array(z.string()),
    optional_permissions: z.array(z.string()),
    side_panel: z.never().optional(),
    content_scripts: z.array(z.object({ match_origin_as_fallback: z.never().optional() })),
  })
  .parse(JSON.parse(readFileSync('.output/chromium-mv3/manifest.json', 'utf8')));
assert(!manifest.permissions.includes('sidePanel'));
assert(!manifest.optional_permissions.includes('downloads.ui'));
assert(manifest.optional_permissions.includes('downloads.shelf'));
const config = readFileSync('wxt.config.ts', 'utf8');
assert(/target:\s*'chrome99'/.test(config));
assert(/cssTarget:\s*'chrome99'/.test(config));
console.log('Chromium 99 package constraints passed.');
