// @vitest-environment node
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyCrx } from '@/scripts/crx-format';

function varint(value: number): Buffer {
  const bytes: number[] = [];
  do {
    bytes.push((value & 127) | (value > 127 ? 128 : 0));
    value = Math.floor(value / 128);
  } while (value);
  return Buffer.from(bytes);
}
function field(id: number, value: Buffer): Buffer {
  return Buffer.concat([varint(id * 8 + 2), varint(value.length), value]);
}

// Ephemeral test identity only; no production signing material is accessed.
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicDer = publicKey.export({ format: 'der', type: 'spki' });
const id = createHash('sha256').update(publicDer).digest().subarray(0, 16);
const extensionId = [...id.toString('hex')]
  .map((v) => String.fromCharCode(97 + parseInt(v, 16)))
  .join('');
function fixture(): Buffer {
  const zip = Buffer.from([0x50, 0x4b, 3, 4, 1, 2, 3, 4]);
  const signed = field(1, id);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(signed.length);
  const signature = sign(
    'sha256',
    Buffer.concat([Buffer.from('CRX3 SignedData\0'), size, signed, zip]),
    privateKey,
  );
  const header = Buffer.concat([
    field(2, Buffer.concat([field(1, publicDer), field(2, signature)])),
    field(10000, signed),
  ]);
  const prefix = Buffer.alloc(12);
  prefix.write('Cr24');
  prefix.writeUInt32LE(3, 4);
  prefix.writeUInt32LE(header.length, 8);
  return Buffer.concat([prefix, header, zip]);
}

describe('CRX3 developer signature verification', () => {
  it('accepts a valid proof and rejects modified payloads and changed identities', () => {
    const crx = fixture();
    expect(verifyCrx(crx, extensionId).extensionId).toBe(extensionId);
    expect(() => verifyCrx(crx, 'a'.repeat(32))).toThrow('identity');
    crx[crx.length - 1] = 99;
    expect(() => verifyCrx(crx, extensionId)).toThrow('signature');
  });
  it('rejects truncated headers before parsing their fields', () => {
    expect(() => verifyCrx(fixture().subarray(0, 11), extensionId)).toThrow('Truncated CRX');
    expect(() => verifyCrx(fixture().subarray(0, 20), extensionId)).toThrow();
  });
});
