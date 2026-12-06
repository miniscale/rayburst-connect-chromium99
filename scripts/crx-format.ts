import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify } from 'node:crypto';

/** Parse only bounded length-delimited fields used by the CRX3 protobuf. */
function fields(bytes: Buffer): Array<[number, Buffer]> {
  let offset = 0;
  const result: Array<[number, Buffer]> = [];
  function varint(): number {
    let value = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      const part = bytes[offset++];
      assert(part !== undefined, 'Truncated protobuf integer');
      value += (part & 127) * 2 ** shift;
      if (!(part & 128)) return value;
    }
    throw new Error('Oversized protobuf integer');
  }
  while (offset < bytes.length) {
    const tag = varint();
    assert.equal(tag & 7, 2, 'Unexpected CRX field encoding');
    const size = varint();
    assert(offset + size <= bytes.length, 'Truncated CRX field');
    result.push([tag >>> 3, bytes.subarray(offset, offset + size)]);
    offset += size;
  }
  return result;
}

/** Verify the developer proof, pinned identity and exact ZIP bytes, not just the header. */
export function verifyCrx(crx: Buffer, expectedId: string) {
  assert(crx.length >= 12, 'Truncated CRX');
  assert.equal(crx.toString('ascii', 0, 4), 'Cr24');
  assert.equal(crx.readUInt32LE(4), 3);
  const length = crx.readUInt32LE(8);
  assert(length > 0 && length <= 1024 * 1024 && length < crx.length - 12);
  const header = fields(crx.subarray(12, 12 + length));
  const signed = header.find(([id]) => id === 10000)?.[1];
  assert(signed, 'Missing signed header');
  const id = fields(signed).find(([id]) => id === 1)?.[1];
  assert(id?.length === 16, 'Invalid CRX ID');
  const extensionId = [...id.toString('hex')]
    .map((value) => String.fromCharCode(97 + parseInt(value, 16)))
    .join('');
  assert.equal(extensionId, expectedId, 'Signing key changed the extension identity');
  const zip = crx.subarray(12 + length);
  assert(zip.length >= 4 && zip.readUInt32LE(0) === 0x04034b50, 'Missing ZIP payload');
  const size = Buffer.alloc(4);
  size.writeUInt32LE(signed.length);
  const payload = Buffer.concat([Buffer.from('CRX3 SignedData\0'), size, signed, zip]);
  const valid = header.some(([type, value]) => {
    if (type !== 2) return false;
    const proof = fields(value);
    const publicKey = proof.find(([field]) => field === 1)?.[1];
    const signature = proof.find(([field]) => field === 2)?.[1];
    if (!publicKey || !signature) return false;
    if (!createHash('sha256').update(publicKey).digest().subarray(0, 16).equals(id)) return false;
    return verify(
      'sha256',
      payload,
      createPublicKey({ key: publicKey, format: 'der', type: 'spki' }),
      signature,
    );
  });
  assert(valid, 'Invalid CRX developer signature');
  return { extensionId, zip, sha256: createHash('sha256').update(crx).digest('hex') };
}
