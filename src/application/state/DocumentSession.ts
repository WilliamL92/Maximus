import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { EditOverlay } from "../../domain/overlay/EditOverlay";
import { HitStore } from "../../domain/search/HitStore";
import { LineReader, LineReaderFactory } from "../ports/LineReader";
import { AbortFlag } from "../ports/SearchEngine";
import { HostEvent } from "../../protocol/HostEvent";
import { WebviewChannel } from "../ports/WebviewChannel";

/** One open file: its index, its unsaved edits, the last search, and the
 *  webview showing it, if any. */
export class DocumentSession {
  readonly index: SparseLineIndex;
  readonly overlay = new EditOverlay();
  reader?: LineReader;
  searchAbort?: AbortFlag;
  hits?: HitStore;
  channel?: WebviewChannel;

  constructor(
    readonly filePath: string,
    readonly fileName: string,
    step: number,
    private readonly readers: LineReaderFactory,
  ) {
    this.index = new SparseLineIndex(step);
  }

  /** Messages go to the webview showing the file; none while it is closed. */
  post(event: HostEvent): void {
    this.channel?.post(event);
  }

  cancelSearch(): void {
    if (this.searchAbort) this.searchAbort.aborted = true;
  }

  originalTotal(): number {
    return this.index.totalLines || 0;
  }

  async openReader(): Promise<void> {
    this.reader = await this.readers.open(this.filePath, this.index);
  }

  /** The reader must be closed before the file is renamed over (Windows). */
  async closeReader(): Promise<void> {
    if (!this.reader) return;
    try {
      await this.reader.close();
    } catch {
      // The descriptor is gone either way; nothing else holds it.
    }
    this.reader = undefined;
  }

  /** Original line `line` as stored, without edits; "" when unreadable. */
  async readOriginalLine(line: number): Promise<string> {
    if (!this.reader) return "";
    const lines = await this.reader.readLines(line, line + 1);
    return lines[0] ?? "";
  }

  dispose(): void {
    this.reader?.close().catch(() => undefined);
  }
}
