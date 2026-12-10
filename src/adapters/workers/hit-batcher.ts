import { HitChunk } from "../../domain/search/HitStore";

const batchSize = 1 << 14;
const maxColumn = 0xffffffff;
const maxLength = 0xffff;

/** Collects hits in typed arrays and hands each batch over whole: the
 *  arrays are transferred, not copied, so a fresh set starts each time.
 *  Line numbers take 64 bits only when they may not fit in 32. */
export class HitBatcher {
  private lines: Uint32Array | Float64Array;
  private cols = new Uint32Array(batchSize);
  private lens = new Uint16Array(batchSize);
  private count = 0;

  constructor(
    private readonly wideLines: boolean,
    private readonly send: (batch: HitChunk, transfer: ArrayBuffer[]) => void,
  ) {
    this.lines = this.newLines();
  }

  emit(line: number, column: number, length: number): void {
    this.lines[this.count] = line;
    this.cols[this.count] = Math.min(column, maxColumn);
    this.lens[this.count] = Math.min(length, maxLength);
    this.count++;
    if (this.count >= batchSize) this.flush();
  }

  flush(): void {
    if (this.count === 0) return;
    const batch: HitChunk = { lines: this.lines, cols: this.cols, lens: this.lens, count: this.count };
    this.lines = this.newLines();
    this.cols = new Uint32Array(batchSize);
    this.lens = new Uint16Array(batchSize);
    this.count = 0;
    this.send(batch, [batch.lines.buffer, batch.cols.buffer, batch.lens.buffer] as ArrayBuffer[]);
  }

  private newLines(): Uint32Array | Float64Array {
    return this.wideLines ? new Float64Array(batchSize) : new Uint32Array(batchSize);
  }
}

/** Thrown once the hit sought is sent: the scan unwinds at once. */
export class FirstHitFound extends Error {}

/** Keeps only the first hit at or after `from`, and sends it at once. */
export class FirstHit extends HitBatcher {
  constructor(
    private readonly from: { line: number; col: number },
    wideLines: boolean,
    send: (batch: HitChunk, transfer: ArrayBuffer[]) => void,
  ) {
    super(wideLines, send);
  }

  override emit(line: number, column: number, length: number): void {
    if (line < this.from.line || (line === this.from.line && column < this.from.col)) return;
    super.emit(line, column, length);
    this.flush();
    throw new FirstHitFound();
  }
}
