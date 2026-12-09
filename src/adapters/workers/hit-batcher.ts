import { HitChunk } from "../../domain/search/HitStore";

const batchSize = 1 << 14;

/** Arrays of their own, so their buffers can be transferred. */
export interface HitBatch extends HitChunk {
  lines: Int32Array<ArrayBuffer>;
  cols: Int32Array<ArrayBuffer>;
  lens: Int16Array<ArrayBuffer>;
}

/** Collects hits in typed arrays and hands each batch over whole: the
 *  arrays are transferred, not copied, so a fresh set starts each time. */
export class HitBatcher {
  private lines = new Int32Array(batchSize);
  private cols = new Int32Array(batchSize);
  private lens = new Int16Array(batchSize);
  private count = 0;

  constructor(private readonly send: (batch: HitBatch) => void) {}

  emit(line: number, column: number, length: number): void {
    this.lines[this.count] = line;
    this.cols[this.count] = column;
    this.lens[this.count] = length;
    this.count++;
    if (this.count >= batchSize) this.flush();
  }

  flush(): void {
    if (this.count === 0) return;
    const batch = { lines: this.lines, cols: this.cols, lens: this.lens, count: this.count };
    this.lines = new Int32Array(batchSize);
    this.cols = new Int32Array(batchSize);
    this.lens = new Int16Array(batchSize);
    this.count = 0;
    this.send(batch);
  }
}
