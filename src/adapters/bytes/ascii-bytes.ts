export function isAsciiLetter(byte: number): boolean {
  return (byte >= 0x41 && byte <= 0x5a) || (byte >= 0x61 && byte <= 0x7a);
}

/** 0-9, A-Z, a-z and _: the bytes of a word, as `\b` sees them. */
export function isWordByte(byte: number): boolean {
  return (byte >= 0x30 && byte <= 0x39) || isAsciiLetter(byte) || byte === 0x5f;
}

export function hasNonAscii(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; i++) if (bytes[i] >= 0x80) return true;
  return false;
}
