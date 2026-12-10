import { FileHandle } from "node:fs/promises";
import { LineHint, SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { EditOverlay } from "../../domain/overlay/EditOverlay";
import { checkedPlan, countLineFeeds, insertedText, PlannedEdit } from "../../domain/save/planned-edit";
import { SaveItem, saveItems } from "../../domain/save/save-items";
import { EolProbe } from "./EolProbe";
import { lineSpan, offsetOfLine } from "./line-offsets";

const noBytes = new Uint8Array(0);

/** Turns the overlay into byte edits of `source`. Offsets are resolved in
 *  file order, each lookup starting from the last one found, so a cluster
 *  of edits costs one index scan, and a deleted range two lookups however
 *  many lines it spans. Every line keeps its own terminator, "\n" or
 *  "\r\n"; inserted lines take their neighbour's. */
export class EditPlanner {
  private hint: LineHint | undefined;
  private readonly eol: EolProbe;

  constructor(
    private readonly overlay: EditOverlay,
    private readonly index: SparseLineIndex,
    private readonly source: FileHandle,
  ) {
    this.eol = new EolProbe(source, index);
  }

  async plan(): Promise<PlannedEdit[]> {
    const edits: PlannedEdit[] = [];
    for (const item of saveItems(this.overlay, this.index.totalLines)) edits.push(await this.planItem(item));
    return checkedPlan(edits, this.index.eofOffset);
  }

  private planItem(item: SaveItem): Promise<PlannedEdit> {
    if (item.kind === "insert") return this.planInsert(item.line, item.lines);
    if (item.kind === "delete") return this.planDelete(item.line, item.end);
    return this.planPatch(item.line, item.content);
  }

  private async planInsert(line: number, lines: string[]): Promise<PlannedEdit> {
    const { totalLines, eofOffset, hasTrailingLine } = this.index;
    const atEnd = line >= totalLines;
    const offset = atEnd ? eofOffset : await this.offsetOf(line);
    const eol = await this.eol.before(offset);
    const after = { bareLast: atEnd && hasTrailingLine, lastSurvives: !this.overlay.isDeleted(totalLines - 1) };
    const data = Buffer.from(insertedText(lines, eol, after), "utf8");
    return { start: offset, end: offset, data, removedLines: 0, addedLines: countLineFeeds(data), patch: false };
  }

  /** Each deleted line takes its line feed with it, but for a last line
   *  that never had one. */
  private async planDelete(line: number, end: number): Promise<PlannedEdit> {
    const { totalLines, eofOffset, hasTrailingLine } = this.index;
    const start = await this.offsetOf(line);
    const toEnd = end >= totalLines;
    const stop = toEnd ? eofOffset : await this.offsetOf(end);
    const removedLines = end - line - (toEnd && hasTrailingLine ? 1 : 0);
    return { start, end: stop, data: noBytes, removedLines, addedLines: 0, patch: false };
  }

  /** Only the text is replaced: the line keeps its own terminator. */
  private async planPatch(line: number, content: string): Promise<PlannedEdit> {
    const span = await lineSpan(this.index, line, this.source, this.hint);
    this.hint = line + 1 < this.index.totalLines ? { line: line + 1, offset: span.next } : { line, offset: span.start };
    const data = Buffer.from(content, "utf8");
    return { start: span.start, end: span.contentEnd, data, removedLines: 0, addedLines: countLineFeeds(data), patch: true };
  }

  private async offsetOf(line: number): Promise<number> {
    const offset = await offsetOfLine(this.index, line, this.source, this.hint);
    if (line < this.index.totalLines) this.hint = { line, offset };
    return offset;
  }
}
