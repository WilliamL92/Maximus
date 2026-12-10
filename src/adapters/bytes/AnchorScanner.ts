import { lineFeedWord } from "./newline-scan";
import { ScanBuffer } from "./ScanBuffer";

const lineFeed = 0x0a;

/** Counts the line feeds of a byte range chunk by chunk and keeps the
 *  start of the line after every `step`-th one: an index worker's whole
 *  output is one number per `step` lines. */
export class AnchorScanner {
  count = 0;
  readonly anchors: number[] = [];
  private untilAnchor: number;

  constructor(private readonly step: number) {
    this.untilAnchor = step;
  }

  /** Scans [from, to) of `buffer`, whose byte 0 is at `base` in the file. */
  scan(buffer: ScanBuffer, from: number, to: number, base: number): void {
    const wordStart = Math.min(to, (from + 3) & ~3);
    const wordEnd = Math.max(wordStart, to & ~3);
    this.scanBytes(buffer.bytes, from, wordStart, base);
    this.scanWords(buffer, wordStart, wordEnd, base);
    this.scanBytes(buffer.bytes, wordEnd, to, base);
  }

  /** Whole words: a word without a line feed costs one test. */
  private scanWords(buffer: ScanBuffer, from: number, to: number, base: number): void {
    const { bytes, words } = buffer;
    const { anchors, step } = this;
    let count = this.count;
    let until = this.untilAnchor;
    for (let i = from; i < to; i += 4) {
      const x = words[i >>> 2] ^ lineFeedWord;
      if (((x - 0x01010101) & ~x & 0x80808080) === 0) continue;
      for (let k = i; k < i + 4; k++) {
        if (bytes[k] !== lineFeed) continue;
        count++;
        if (--until !== 0) continue;
        anchors.push(base + k + 1);
        until = step;
      }
    }
    this.count = count;
    this.untilAnchor = until;
  }

  private scanBytes(bytes: Buffer, from: number, to: number, base: number): void {
    for (let i = from; i < to; i++) {
      if (bytes[i] !== lineFeed) continue;
      this.count++;
      if (--this.untilAnchor !== 0) continue;
      this.anchors.push(base + i + 1);
      this.untilAnchor = this.step;
    }
  }
}
