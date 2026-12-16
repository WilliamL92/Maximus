import { AbortFlag } from "../../domain/cancel/AbortFlag";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { EditOverlay } from "../../domain/overlay/EditOverlay";
import { BackupFile } from "../../domain/overlay/backup-file";
import { HitCounts } from "../../domain/search/HitCounts";
import { HostEvent } from "../../protocol/HostEvent";
import { FileIdentity } from "../ports/FileProbe";
import { LineReader, LineReaderFactory } from "../ports/LineReader";
import { WebviewChannel } from "../ports/WebviewChannel";
import { FileGate } from "./FileGate";
import { SearchJob } from "./SearchJob";
import { TaskQueue } from "./TaskQueue";

/** A read of the file in the workers, which a rename stops and waits for. */
export interface FileRead {
  readonly abort: AbortFlag;
  done: Promise<void>;
}

/** One open file: its index, its unsaved edits, the last search, and the
 *  webview showing it, if any. */
export class DocumentSession {
  readonly index: SparseLineIndex;
  readonly overlay = new EditOverlay();
  readonly queue = new TaskQueue();
  readonly gate = new FileGate();
  /** Stops indexing, searching and replacing once the document closes. */
  readonly lifetime = new AbortFlag();
  reader?: LineReader;
  hitCounts?: HitCounts;
  search?: SearchJob;
  find?: FileRead;
  readonly hitReads = new Set<FileRead>();
  channel?: WebviewChannel;
  disposed = false;
  /** The file the index describes; out of date while `identityJob` runs. */
  identity?: FileIdentity;
  identityJob?: Promise<void>;
  /** Indexing and first open, started once per document. */
  bootstrap?: Promise<void>;
  bootstrapError?: string;
  /** Edits from a hot exit backup, applied once the index is ready. */
  pendingRestore?: BackupFile;
  /** Revision of the document as the webview knows it: every change the
   *  webview did not make itself moves it on, so an edit computed from
   *  lines that changed or moved since is not applied. */
  rev = 0;
  /** Webview edits handled so far, applied or not: sent with `rev`. */
  editsSeen = 0;
  /** Moves on when the numbering of the lines on disk changes: an undo
   *  step that names a line by number is valid within one epoch only. */
  lineEpoch = 0;
  /** Moves on when the overlay is emptied (save, revert). */
  overlayEpoch = 0;
  private readonly cleanups: Array<() => void> = [];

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
    this.search?.abort.abort();
    this.hitCounts = undefined;
    for (const read of this.hitReads) read.abort.abort();
  }

  originalTotal(): number {
    return this.index.totalLines || 0;
  }

  virtualTotal(): number {
    return this.overlay.virtualLineCount(this.originalTotal());
  }

  /** Closes a reader whose open ends after `dispose`: nothing else would. */
  async openReader(): Promise<void> {
    if (this.disposed) return;
    const reader = await this.readers.open(this.filePath, this.index);
    if (!this.disposed) {
      this.reader = reader;
      return;
    }
    await reader.close().catch(() => undefined);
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

  /** Runs `cleanup` when the document closes. */
  onDispose(cleanup: () => void): void {
    this.cleanups.push(cleanup);
  }

  /** Stops indexing, searching and replacing at once: their threads end
   *  instead of running to completion for nobody. */
  dispose(): void {
    this.disposed = true;
    this.lifetime.abort();
    this.cancelSearch();
    this.find?.abort.abort();
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    this.reader?.close().catch(() => undefined);
    this.gate.open();
  }
}
