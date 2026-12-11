import { writeSync } from "node:fs";
import { MaximusError } from "../../domain/errors/MaximusError";
import { AnchorScanner } from "../bytes/AnchorScanner";
import { threadBuffer } from "./thread-buffers";

const sinkBytes = 1 << 22;

/** The output of a Replace All: buffers the new bytes, finds the index
 *  anchors of the new file in them, and writes them out. */
export class ReplaceSink {
  private readonly buffer = threadBuffer("write", sinkBytes);
  private length = 0;
  private readonly scanner: AnchorScanner;
  /** Bytes handed to the file so far. */
  written = 0;
  lastByte = -1;

  constructor(
    private readonly descriptor: number,
    step: number,
  ) {
    this.scanner = new AnchorScanner(step);
  }

  get newlines(): number {
    return this.scanner.count;
  }

  get anchors(): number[] {
    return this.scanner.anchors;
  }

  /** A native copy that allocates nothing: a view per call would cost two
   *  allocations per replacement. */
  append(source: Buffer, from: number, to: number): void {
    const target = this.buffer.bytes;
    for (let at = from; at < to; ) {
      const take = Math.min(to - at, target.length - this.length);
      source.copy(target, this.length, at, at + take);
      this.length += take;
      at += take;
      if (this.length === target.length) this.flush();
    }
  }

  appendText(text: string): void {
    if (text.length === 0) return;
    const target = this.buffer.bytes;
    // At most 3 bytes per UTF-16 unit: when it surely fits, it is encoded
    // straight into the buffer.
    if (text.length * 3 <= target.length - this.length) {
      this.length += target.write(text, this.length, "utf8");
      if (this.length === target.length) this.flush();
      return;
    }
    const bytes = Buffer.from(text, "utf8");
    this.append(bytes, 0, bytes.length);
  }

  flush(): void {
    if (this.length === 0) return;
    const bytes = this.buffer.bytes;
    this.scanner.scan(this.buffer, 0, this.length, this.written);
    for (let done = 0; done < this.length; ) {
      const wrote = writeSync(this.descriptor, bytes, done, this.length - done);
      // A short write (disk full, quota) is an error, never a truncated file.
      if (!(wrote > 0)) throw new MaximusError("writeFailed", "Write failed (no space left on device?).");
      done += wrote;
    }
    this.lastByte = bytes[this.length - 1];
    this.written += this.length;
    this.length = 0;
  }
}
