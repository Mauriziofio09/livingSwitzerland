/**
 * Minimal Protocol Buffers reader (wire format only, no schema).
 *
 * A protobuf message is a list of fields. Each field starts with a "tag" varint:
 *   tag = (fieldNumber << 3) | wireType
 * wireType 0 = varint, 1 = 8 bytes, 2 = length-delimited (strings, bytes, sub-messages, packed arrays), 5 = 4 bytes.
 * A varint stores 7 bits per byte; the top bit says "more bytes follow".
 *
 * We use this to read GTFS-RT and OSM PBF without a big code generator.
 */
export type WireValue = { wire: 0; value: number } | { wire: 1 | 5; bytes: Uint8Array } | { wire: 2; bytes: Uint8Array };

export class ProtoReader {
  readonly buf: Uint8Array;
  readonly end: number;
  pos: number;
  constructor(buf: Uint8Array, start = 0, end = buf.length) {
    this.buf = buf;
    this.pos = start;
    this.end = end;
  }

  get done(): boolean {
    return this.pos >= this.end;
  }

  /** Read an unsigned varint. Uses floating-point math so values up to 2^53 stay exact (enough for OSM ids and timestamps). */
  varint(): number {
    let result = 0, mul = 1, byte: number;
    do {
      if (this.pos >= this.end) throw new Error('Truncated varint');
      byte = this.buf[this.pos++]!;
      result += (byte & 0x7f) * mul;
      mul *= 128;
    } while (byte & 0x80);
    return result;
  }

  /** Signed varint in "zigzag" form: 0→0, 1→-1, 2→1, 3→-2 … */
  svarint(): number {
    const v = this.varint();
    return v % 2 === 0 ? v / 2 : -(v + 1) / 2;
  }

  bytes(): Uint8Array {
    const len = this.varint();
    const out = this.buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    return out;
  }

  /** Read the next field as { field number, value }. */
  next(): { field: number; v: WireValue } {
    const tag = this.varint();
    const field = Math.floor(tag / 8), wire = tag & 7;
    switch (wire) {
      case 0: return { field, v: { wire: 0, value: this.varint() } };
      case 1: this.pos += 8; return { field, v: { wire: 1, bytes: this.buf.subarray(this.pos - 8, this.pos) } };
      case 2: return { field, v: { wire: 2, bytes: this.bytes() } };
      case 5: this.pos += 4; return { field, v: { wire: 5, bytes: this.buf.subarray(this.pos - 4, this.pos) } };
      default: throw new Error(`Unsupported wire type ${wire}`);
    }
  }
}

const utf8 = new TextDecoder();
export const text = (b: Uint8Array): string => utf8.decode(b);

/** Decode a packed repeated varint field (optionally zigzag-signed). */
export function packed(b: Uint8Array, signed = false): number[] {
  const r = new ProtoReader(b);
  const out: number[] = [];
  while (!r.done) out.push(signed ? r.svarint() : r.varint());
  return out;
}
