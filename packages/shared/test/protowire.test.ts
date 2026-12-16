import { describe, expect, it } from 'vitest';
import { packed, ProtoReader, text } from '../src/protowire.ts';

describe('ProtoReader', () => {
  it('reads varints, strings and zigzag', () => {
    // field 1 varint 150 (08 96 01), field 2 string "hi" (12 02 68 69)
    const r = new ProtoReader(Uint8Array.from([0x08, 0x96, 0x01, 0x12, 0x02, 0x68, 0x69]));
    const a = r.next();
    expect(a).toEqual({ field: 1, v: { wire: 0, value: 150 } });
    const b = r.next();
    expect(b.field).toBe(2);
    expect(b.v.wire === 2 && text(b.v.bytes)).toBe('hi');
    expect(r.done).toBe(true);
    expect(packed(Uint8Array.from([0, 1, 2, 3]), true)).toEqual([0, -1, 1, -2]);
  });
  it('handles large varints exactly', () => {
    // 2^40 + 5 encoded as varint
    let n = 2 ** 40 + 5; const bytes: number[] = [];
    while (n >= 128) { bytes.push((n % 128) | 0x80); n = Math.floor(n / 128); }
    bytes.push(n);
    expect(new ProtoReader(Uint8Array.from(bytes)).varint()).toBe(2 ** 40 + 5);
  });
});
