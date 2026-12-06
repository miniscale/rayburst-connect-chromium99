import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const source = '.output/chromium-mv3';
const stage = '.output/crx-stage';
rmSync(stage, { recursive: true, force: true });
cpSync(source, stage, { recursive: true });
const manifest: unknown = JSON.parse(readFileSync(`${stage}/manifest.json`, 'utf8'));
if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest))
  throw new Error('Invalid extension manifest');
Reflect.deleteProperty(manifest, 'key');
writeFileSync(`${stage}/manifest.json`, JSON.stringify(manifest));
