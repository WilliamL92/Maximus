const lineFeed = 0x0a;
const carriageReturn = 0x0d;

/** Decodes the lines of successive reads into `out`. A line split across
 *  reads is carried over, but only its first `maxLineBytes` + 1 bytes:
 *  enough to know it is too long, never a huge line held whole in memory. */
export class LineAssembler {
  /** True once a line had to be cut. */
  truncated = false;
  private carry: Buffer | null = null;
  private carried = 0;
  private carryOverflows = false;

  constructor(
    private readonly out: string[],
    private readonly wanted: number,
    private readonly truncatedMark: string,
    private readonly maxLineBytes: number,
  ) {}

  get done(): boolean {
    return this.out.length >= this.wanted;
  }

  /** Takes the complete lines of buffer [from, length); returns where the
   *  unfinished rest starts. */
  take(buffer: Buffer, from: number, length: number): number {
    let position = from;
    while (!this.done) {
      const feed = buffer.indexOf(lineFeed, position);
      if (feed === -1 || feed >= length) break;
      if (this.carried === 0 && !this.carryOverflows) this.pushWhole(buffer, position, feed);
      else this.finishCarried(buffer, position, feed);
      position = feed + 1;
    }
    return position;
  }

  /** Keeps buffer [from, to), the start of a line, for the next read. */
  keep(buffer: Buffer, from: number, to: number): void {
    if (to > from) this.append(buffer, from, to);
  }

  /** The end of the file: what is carried is the last line, which has no
   *  terminator, so nothing is stripped from it. */
  flush(): void {
    if (this.carried > 0 && !this.done) this.pushCarried(this.carried);
  }

  private pushWhole(buffer: Buffer, from: number, feed: number): void {
    const end = feed > from && buffer[feed - 1] === carriageReturn ? feed - 1 : feed;
    if (end - from > this.maxLineBytes) this.pushCut(buffer, from);
    else this.out.push(buffer.toString("utf8", from, end));
  }

  private finishCarried(buffer: Buffer, from: number, feed: number): void {
    this.append(buffer, from, feed);
    let length = this.carried;
    if (!this.carryOverflows && length > 0 && this.carry?.[length - 1] === carriageReturn) length--;
    this.pushCarried(length);
  }

  private pushCarried(length: number): void {
    const carry = this.carry;
    if (!carry) return;
    if (this.carryOverflows || length > this.maxLineBytes) this.pushCut(carry, 0);
    else this.out.push(carry.toString("utf8", 0, length));
    this.carried = 0;
    this.carryOverflows = false;
  }

  private pushCut(buffer: Buffer, from: number): void {
    this.out.push(buffer.toString("utf8", from, from + this.maxLineBytes) + this.truncatedMark);
    this.truncated = true;
  }

  private append(buffer: Buffer, from: number, to: number): void {
    this.carry ??= Buffer.allocUnsafe(this.maxLineBytes + 1);
    const room = this.maxLineBytes + 1 - this.carried;
    if (to - from > room) this.carryOverflows = true;
    const take = Math.min(to - from, room);
    if (take <= 0) return;
    buffer.copy(this.carry, this.carried, from, from + take);
    this.carried += take;
  }
}
