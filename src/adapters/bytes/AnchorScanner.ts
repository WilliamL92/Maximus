import { feedLanes, feedsIn } from "./newline-scan";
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

  /** Scans [from, to) of `buffer`, whose byte 0 is at `base` in the file,
   *  in one pass: only a word holding an anchor is read byte by byte. */
  scan(buffer: ScanBuffer, from: number, to: number, base: number): void {
    const wordStart = Math.min(to, (from + 3) & ~3);
    const wordEnd = Math.max(wordStart, to & ~3);
    this.scanBytes(buffer.bytes, from, wordStart, base);
    for (let w = wordStart >>> 2; w < wordEnd >>> 2; w++) {
      w = this.skipWords(buffer.words, w, wordEnd >>> 2);
      if (w < wordEnd >>> 2) this.scanBytes(buffer.bytes, w << 2, (w + 1) << 2, base);
    }
    this.scanBytes(buffer.bytes, wordEnd, to, base);
  }

  /** The first word of [from, end) holding the next anchor's line feed, or
   *  `end`, the feeds before it counted. A loop of its own: V8 compiles it
   *  half as fast with the byte walk inside. */
  private skipWords(words: Uint32Array, from: number, end: number): number {
    let count = this.count;
    let until = this.untilAnchor;
    let w = from;
    for (; w < end; w++) {
      const lanes = feedLanes(words[w]);
      if (lanes === 0) continue;
      const feeds = feedsIn(lanes);
      if (feeds >= until) break;
      count += feeds;
      until -= feeds;
    }
    this.count = count;
    this.untilAnchor = until;
    return w;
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
