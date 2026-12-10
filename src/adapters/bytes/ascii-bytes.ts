import { ScanBuffer } from "./ScanBuffer";

function lowerByte(byte: number): number {
  return byte >= 0x41 && byte <= 0x5a ? byte + 32 : byte;
}

/** The ASCII lower case of `source` [from, length) into `target`, four
 *  bytes per step. Bytes from 0x80 up are copied as they are, so UTF-8
 *  survives and a lower case ASCII needle can be found with `indexOf`.
 *  `from` is rounded down to a word: up to 3 bytes before it are lowered
 *  again, harmless while `source` still holds them. */
export function lowerAsciiInto(source: ScanBuffer, target: ScanBuffer, length: number, from = 0): void {
  const sourceWords = source.words;
  const targetWords = target.words;
  const wordCount = length >>> 2;
  for (let i = from >>> 2; i < wordCount; i++) {
    const x = sourceWords[i];
    const low = x & 0x7f7f7f7f;
    // Bit 7 of a lane is set when that byte is in A..Z.
    const upper = (low + 0x3f3f3f3f) & ~(low + 0x25252525) & ~x & 0x80808080;
    targetWords[i] = x | (upper >>> 2);
  }
  const sourceBytes = source.bytes;
  const targetBytes = target.bytes;
  for (let i = wordCount << 2; i < length; i++) targetBytes[i] = lowerByte(sourceBytes[i]);
}

/** The ASCII lower case of a short buffer: a needle. */
export function toLowerAscii(bytes: Uint8Array): Buffer {
  const lowered = Buffer.allocUnsafe(bytes.length);
  for (let i = 0; i < bytes.length; i++) lowered[i] = lowerByte(bytes[i]);
  return lowered;
}

/** 0-9, A-Z, a-z and _: the bytes of a word, as `\b` sees them. */
export function isWordByte(byte: number): boolean {
  return (
    (byte >= 0x30 && byte <= 0x39) || (byte >= 0x41 && byte <= 0x5a) || (byte >= 0x61 && byte <= 0x7a) || byte === 0x5f
  );
}

export function hasNonAscii(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; i++) if (bytes[i] >= 0x80) return true;
  return false;
}
