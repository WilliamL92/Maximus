/** One block of memory seen both as bytes (for reads, `indexOf` and
 *  decoding) and as 32 bit words, for the loops that test four bytes at a
 *  time. Allocated once and reused for every chunk: no allocation, page
 *  fault or garbage per chunk. */
export class ScanBuffer {
  readonly bytes: Buffer;
  readonly words: Uint32Array;

  constructor(size: number) {
    // A multiple of 4, so the word view covers every byte.
    const memory = new ArrayBuffer((size + 3) & ~3);
    this.bytes = Buffer.from(memory);
    this.words = new Uint32Array(memory);
  }
}
