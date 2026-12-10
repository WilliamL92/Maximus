import { FileHandle } from "node:fs/promises";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { lineSpan } from "./line-offsets";

/** The terminator lines inserted at an offset take: that of the line
 *  ending just before it, else the first line's ("\n" for an empty file). */
export class EolProbe {
  private firstLineEol: string | null = null;
  private readonly probe = Buffer.allocUnsafe(2);

  constructor(
    private readonly source: FileHandle,
    private readonly index: SparseLineIndex,
  ) {}

  async before(offset: number): Promise<string> {
    if (offset > 0) {
      const from = Math.max(0, offset - 2);
      const { bytesRead } = await this.source.read(this.probe, 0, offset - from, from);
      if (bytesRead > 0 && this.probe[bytesRead - 1] === 0x0a) {
        return bytesRead === 2 && this.probe[0] === 0x0d ? "\r\n" : "\n";
      }
    }
    // The top of the file, or after a last line without a terminator.
    this.firstLineEol ??= await this.firstEol();
    return this.firstLineEol;
  }

  private async firstEol(): Promise<string> {
    if (this.index.totalLines === 0) return "\n";
    const span = await lineSpan(this.index, 0, this.source);
    return span.next - span.contentEnd === 2 ? "\r\n" : "\n";
  }
}
