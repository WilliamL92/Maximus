import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import * as crypto from 'crypto';
import { SparseLineIndex, patchSparseIndex } from './lineIndex';
import { parallelBuildIndex } from './parallelIndex';
import { FileReader } from './fileReader';
import { EditOverlay, OverlaySnapshot, PartialLineError, RangeEditResult, StaleRangeError } from './editOverlay';
import { parallelSearch } from './parallelSearch';
import { HitStore } from './hitStore';
import { replaceAllInFile } from './replaceAll';
import { AbortFlag, isAbortError } from './parallelism';
import { ORPHAN_MIN_AGE_MS, cleanupOrphanTmp, resolveWriteTarget } from './atomicFile';
import { FileIdentity, identifyFile, stillDescribes } from './fileIdentity';

const noop = () => undefined;

type DocumentEdit = vscode.CustomDocumentEditEvent<MaximusDocument>;
type DocumentChange = DocumentEdit | vscode.CustomDocumentContentChangeEvent<MaximusDocument>;

const CHANGED_ON_DISK =
  'The file was changed on disk by another program since it was opened, so the pending edits cannot be ' +
  'applied safely. Run "File: Revert File" to reload it.';

interface SearchParams {
  query: string;
  isRegex: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
}

interface SearchJob {
  abort: AbortFlag;
  params: SearchParams;
  requestId: number | undefined;
  /** Settles when the workers of this search are gone. Never rejects. */
  done: Promise<void>;
  /** true once the search may hold handles on the file. */
  started: boolean;
  finished: boolean;
}

/** Unsaved edits written by `backupCustomDocument` (hot exit). */
interface BackupFile {
  size: number;
  mtimeMs: number;
  /** `FileIdentity.digest` of the file the edits were made on. */
  digest: string;
  overlay: OverlaySnapshot;
}

/** One edit, as it was applied: how to take it back and how to redo it.
 *  Both run inside the document queue and never reject. */
interface HistoryStep {
  undo(): Promise<void>;
  redo(): Promise<void>;
}

/** What an undo/redo did: `false` when it no longer applies (nothing was
 *  changed), else how to tell the webview about the change. */
type StepOutcome = false | (() => void);

class MaximusDocument implements vscode.CustomDocument {
  readonly index: SparseLineIndex;
  readonly overlay = new EditOverlay();
  reader?: FileReader;
  /** Results of the last search (compact typed arrays). */
  hits?: HitStore;
  search?: SearchJob;
  disposed = false;

  /** Index build + first open of the reader; started once per document. */
  bootstrap?: Promise<void>;
  bootstrapError?: string;
  readonly lifetime = new AbortFlag();

  /** File the index describes (set after indexing and after every write). */
  identity?: FileIdentity;
  /** Identification under way: `identity` is out of date until it ends. */
  identityJob?: Promise<void>;
  /** Edits recovered from a hot-exit backup, applied once the index is ready. */
  pendingRestore?: BackupFile;

  /**
   * Bumped whenever the numbering of the lines on disk changes (a save that
   * adds or removes lines, a reload). Undo steps that address a line by
   * its number are only valid within one epoch.
   */
  lineEpoch = 0;
  /**
   * Bumped whenever the overlay is emptied (save, revert). Undo steps that
   * restore a piece of overlay state are only valid within one epoch.
   */
  overlayEpoch = 0;
  /**
   * Revision of the document as the webview knows it. The webview shows
   * its own edits before we have applied them, and sends each one with the
   * revision it was computed against. Edits we accept leave it unchanged;
   * every change the webview did not make itself (undo, redo, revert,
   * Replace All, a reload from disk) and every edit we turn down moves it
   * on. An edit that carries another revision was computed from lines that
   * have changed or moved since: it is not applied.
   */
  rev = 0;
  /** Number of edits of the webview handled so far (applied or not). Sent
   *  along with `rev`: the webview can tell whether some of its edits were
   *  still on their way when we wrote a message. */
  editsSeen = 0;

  orphanTimer?: NodeJS.Timeout;

  private _onDidChange = new vscode.EventEmitter<DocumentChange>();
  readonly onDidChange = this._onDidChange.event;

  // ---- Undo history ------------------------------------------------------
  // VS Code owns the undo stack the user sees, but all it holds is one
  // opaque entry per edit, and it can be one step behind us: an undo typed
  // right after a keystroke reaches us *after* that keystroke, while VS Code
  // names the entry before it. Taking "that entry" back underneath a newer
  // edit would write old text over lines that have changed or moved since.
  // So the order is kept here, like in any text editor: "undo" takes back
  // the edit applied last, "redo" re-applies the edit undone last. When
  // nothing races, that is exactly the entry VS Code meant.
  /** Edits applied, oldest first. */
  private done: HistoryStep[] = [];
  /** Edits taken back, in the order they were (the last one is redone first). */
  private undone: HistoryStep[] = [];
  /** `done` as it was at the last save: where a revert goes back to. */
  private doneAtSave: HistoryStep[] = [];

  // ---- What VS Code believes --------------------------------------------
  // VS Code alone decides whether the tab is shown as modified, and whether
  // closing it asks to save. It derives that from its position in the undo
  // stack compared to the position at the last save — which is not always
  // the truth: after "save, undo, type something else" the stack is back
  // on the saved position although the content differs, and an undo that
  // crosses a save on the wire is counted as saved. The fields below replay
  // that bookkeeping so we can tell VS Code about unsaved edits it would
  // otherwise miss (see `flagModified`).
  private stackSize = 0;
  private stackPos = -1;
  /** Positions VS Code may hold as "saved" (several only when an undo or
   *  a redo raced with a save). */
  private savedPos = new Set<number>([-1]);
  /** VS Code was told explicitly that the content changed. */
  private flagged = false;
  /** Opened from a hot-exit backup: modified until saved or reverted. */
  fromBackup = false;
  /** Set when the bookkeeping above can no longer be trusted. */
  private unsure = false;
  /** Stack positions seen while VS Code is acknowledging a save. */
  private settling: Set<number> | null = null;
  /** Number of the last save VS Code asked for. */
  saveCalls = 0;
  /** Edits announced to VS Code, and how many of them it is known to have
   *  processed (see `confirmEdits`). */
  private announced = 0;
  private confirmed = 0;
  private confirmTimer?: NodeJS.Timeout;

  // ---- Serialization ---------------------------------------------------
  // Everything that changes the document (edits, undo/redo, save, revert,
  // Replace All) runs through one FIFO queue: operations are applied in the
  // order they were requested and never interleave. A keystroke typed while
  // a save is running is applied right after it (on top of the saved file),
  // instead of being wiped with the edits the save has just written.
  private tail: Promise<void> = Promise.resolve();
  /** Settles when every edit queued so far has been applied. Line reads
   *  wait for it, so they never return a state older than an edit the
   *  webview already displays. */
  editsApplied: Promise<void> = Promise.resolve();
  /**
   * Non-null while the file is being swapped on disk (from just before the
   * rename until the index matches the new file again): reads and searches
   * wait for it. On Windows any open handle makes the rename fail.
   */
  gate: Promise<void> | null = null;
  private openGate: (() => void) | null = null;

  constructor(public readonly uri: vscode.Uri, step: number) {
    this.index = new SparseLineIndex(uri.fsPath, step);
  }

  enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(task, task);
    this.tail = run.then(noop, noop);
    return run;
  }

  enqueueEdit<T>(task: () => Promise<T>): Promise<T> {
    const run = this.enqueue(task);
    this.editsApplied = run.then(noop, noop);
    return run;
  }

  closeGate(): void {
    if (this.gate) return;
    this.gate = new Promise<void>((resolve) => { this.openGate = resolve; });
  }

  releaseGate(): void {
    const open = this.openGate;
    this.gate = null;
    this.openGate = null;
    if (open) open();
  }

  /** Registers an edit that has just been applied and tells VS Code. */
  recordEdit(step: HistoryStep, label: string): void {
    this.done.push(step);
    this.undone.length = 0;
    // VS Code drops whatever could still be redone and appends the edit.
    this.stackPos++;
    this.stackSize = this.stackPos + 1;
    this.announced++;
    this.confirmEdits();
    this._onDidChange.fire({
      document: this,
      undo: () => { this.stackMoved(-1); return this.enqueueEdit(() => this.travel(false)); },
      redo: () => { this.stackMoved(1); return this.enqueueEdit(() => this.travel(true)); },
      label,
    });
  }

  /** One step back (undo) or forward (redo). Runs inside the queue. */
  private async travel(forward: boolean): Promise<void> {
    const from = forward ? this.undone : this.done;
    const step = from.pop();
    // No step: VS Code holds an entry we have nothing for (see above).
    if (step) {
      (forward ? this.done : this.undone).push(step);
      await (forward ? step.redo() : step.undo());
    }
    // VS Code has moved in its stack either way, and may now be on the
    // position it regards as saved.
    this.flagModified();
  }

  /** The history can no longer be relied on: nothing is undoable anymore. */
  forgetHistory(): void {
    this.done = [];
    this.undone = [];
    this.doneAtSave = [];
  }

  /** The document shows the saved file again (revert). Runs in the queue. */
  historyReverted(): void {
    this.done = this.doneAtSave.slice();
    this.undone = [];
  }

  private stackMoved(delta: number): void {
    this.stackPos += delta;
    if (this.settling) this.settling.add(this.stackPos);
  }

  /**
   * Shortly after the last edit, makes one round trip to VS Code: when the
   * answer is back, every edit announced before it left has been processed
   * there. A revert tells us nothing about what VS Code had received when
   * it decided to revert; this is how we know (see `reverted`).
   */
  private confirmEdits(): void {
    if (this.confirmTimer) {
      this.confirmTimer.refresh();
      return;
    }
    this.confirmTimer = setTimeout(() => {
      this.confirmTimer = undefined;
      if (this.disposed) return;
      const upTo = this.announced;
      const done = () => { if (upTo > this.confirmed) this.confirmed = upTo; };
      vscode.commands.executeCommand('noop').then(done, done);
    }, 50);
    this.confirmTimer.unref?.();
  }

  /** true when VS Code certainly shows the document as modified. */
  private shownModified(): boolean {
    if (this.flagged) return true;
    if (this.unsure) return false;
    return this.stackSize > 0 ? !this.savedPos.has(this.stackPos) : this.fromBackup;
  }

  /**
   * Makes sure VS Code shows the document as modified whenever edits are
   * pending. A no-op in the normal case; otherwise VS Code is told that
   * the content changed, which keeps the tab modified until the next save
   * or revert.
   */
  flagModified(): void {
    if (this.disposed || !this.overlay.isDirty() || this.shownModified()) return;
    this.flagged = true;
    this._onDidChange.fire({ document: this });
  }

  /** A save succeeded; VS Code is about to be told. */
  saveResolved(): void {
    this.flagged = false;
    this.fromBackup = false;
    this.settling = new Set<number>([this.stackPos]);
    this.doneAtSave = this.done.slice();
  }

  /**
   * VS Code has processed the answer of save number `call` (or `reached`
   * is false: we could not make sure of it).
   */
  saveSettled(call: number, reached: boolean): void {
    const seen = this.settling;
    this.settling = null;
    if (!seen) return;
    if (!reached) this.unsure = true;
    if (reached && call === this.saveCalls) {
      // The stack position VS Code recorded is one of those we saw.
      this.savedPos = seen;
      this.unsure = false;
    } else {
      // A newer save superseded this one: VS Code may have ignored it.
      for (const p of seen) this.savedPos.add(p);
    }
  }

  /** VS Code went back to its saved position and forgot what came after. */
  reverted(): void {
    this.flagged = false;
    this.fromBackup = false;
    // An edit announced just before may reach VS Code after its revert, and
    // end up on top of the stack it has just rewound: we cannot tell.
    if (this.savedPos.size !== 1 || this.confirmed !== this.announced) this.unsure = true;
    let pos = -1;
    for (const p of this.savedPos) if (p > pos) pos = p;
    this.stackPos = pos;
    this.stackSize = pos + 1;
  }

  dispose(): void {
    this.disposed = true;
    // Stops indexing, searching and replacing: their worker threads are
    // terminated at once instead of running to completion for nobody.
    this.lifetime.abort();
    if (this.search) this.search.abort.abort();
    this.hits = undefined;
    if (this.orphanTimer) clearTimeout(this.orphanTimer);
    if (this.confirmTimer) clearTimeout(this.confirmTimer);
    this._onDidChange.dispose();
    if (this.reader) this.reader.close().catch(noop);
    this.releaseGate();
  }
}

export class MaximusEditorProvider implements vscode.CustomEditorProvider<MaximusDocument> {
  public static readonly viewType = 'maximus.editor';

  static register(context: vscode.ExtensionContext): vscode.Disposable {
    return vscode.window.registerCustomEditorProvider(
      MaximusEditorProvider.viewType,
      new MaximusEditorProvider(context),
      {
        webviewOptions: { retainContextWhenHidden: true },
        supportsMultipleEditorsPerDocument: false,
      }
    );
  }

  // Edits carry undo/redo callbacks; a bare `{ document }` only says "the
  // content changed" (VS Code tells the two apart at run time).
  private readonly _onDidChangeCustomDocument = new vscode.EventEmitter<DocumentChange>();
  readonly onDidChangeCustomDocument =
    this._onDidChangeCustomDocument.event as vscode.Event<DocumentEdit>;

  /** Tracks panel <-> document so save() can post messages back. */
  private readonly _panels = new Map<MaximusDocument, vscode.WebviewPanel>();

  constructor(private readonly context: vscode.ExtensionContext) {}

  /** Posts to the panel currently showing the document, if any. Never throws. */
  private post(doc: MaximusDocument, msg: unknown): void {
    const panel = this._panels.get(doc);
    if (!panel) return;
    try {
      void panel.webview.postMessage(msg).then(undefined, noop);
    } catch { /* panel disposed in the meantime */ }
  }

  private workerSetting(): number {
    return vscode.workspace.getConfiguration('maximus').get<number>('searchWorkers', 0);
  }

  /** `maximus.durableSave`: wait for the disk before replacing a file. */
  private durableSetting(): boolean {
    return vscode.workspace.getConfiguration('maximus').get<boolean>('durableSave', false) === true;
  }

  async openCustomDocument(
    uri: vscode.Uri,
    ctx: vscode.CustomDocumentOpenContext,
    _token: vscode.CancellationToken
  ): Promise<MaximusDocument> {
    const step = vscode.workspace.getConfiguration('maximus').get<number>('indexEveryNLines', 1000);
    const doc = new MaximusDocument(uri, step);
    doc.onDidChange((e) => this._onDidChangeCustomDocument.fire(e));
    if (ctx.backupId) {
      doc.fromBackup = true;
      doc.pendingRestore = await readBackup(ctx.backupId);
    }
    return doc;
  }

  async resolveCustomEditor(
    document: MaximusDocument,
    panel: vscode.WebviewPanel,
    _token: vscode.CancellationToken
  ): Promise<void> {
    const filePath = document.uri.fsPath;
    const cfg = vscode.workspace.getConfiguration('maximus');
    const buffer = cfg.get<number>('bufferLines', 20);

    panel.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')],
    };

    // Handshake: wait for the webview to be ready before sending progress
    // messages, otherwise they may be lost if the script hasn't loaded yet.
    let webviewReadyResolve: (() => void) | undefined;
    const webviewReady = new Promise<void>((res) => { webviewReadyResolve = res; });

    const sub = panel.webview.onDidReceiveMessage((msg) => {
      if (msg && msg.type === 'webviewReady') {
        if (webviewReadyResolve) { webviewReadyResolve(); webviewReadyResolve = undefined; }
        return;
      }
      this.onMessage(document, msg).catch((e) => {
        this.post(document, { type: 'error', message: safeErrorMessage(e) });
        // An edit that failed half-way must not leave the webview waiting
        // for its answer, nor showing something that was not applied.
        if (msg.type === 'edit' || msg.type === 'editRange') {
          this.refuseEdit(document, Number.isSafeInteger(msg.requestId) ? msg.requestId : undefined);
        }
      });
    });
    this._panels.set(document, panel);
    panel.onDidDispose(() => {
      sub.dispose();
      if (this._panels.get(document) === panel) this._panels.delete(document);
    });

    panel.webview.html = this.renderHtml(panel.webview, filePath, buffer);

    // IMPORTANT: launch indexing in the background and return immediately.
    // If we awaited here, VS Code wouldn't display the webview (black screen
    // + small default loading bar) until indexing finishes, which can take
    // a long time for large files.
    void this.attachPanel(document, filePath, webviewReady);
  }

  private async attachPanel(
    document: MaximusDocument,
    filePath: string,
    webviewReady: Promise<void>
  ): Promise<void> {
    // Wait for the handshake (3s safety timeout) so we don't lose the
    // first progress messages.
    await Promise.race([webviewReady, new Promise<void>((r) => setTimeout(r, 3000))]);
    if (document.disposed) return;
    // The document is indexed once, even if VS Code hands us a new panel
    // for it later (editor moved to another window, for instance).
    if (!document.bootstrap) document.bootstrap = this.bootstrapDocument(document, filePath);
    await document.bootstrap;
    if (document.disposed) return;
    if (document.bootstrapError !== undefined) {
      this.post(document, { type: 'error', message: 'Open failed: ' + document.bootstrapError });
      return;
    }
    this.post(document, {
      type: 'ready',
      totalLines: document.overlay.virtualLineCount(document.index.totalLines),
      totalBytes: document.index.totalBytes,
      fileName: path.basename(filePath),
      language: detectLanguage(filePath),
      rev: document.rev, seen: document.editsSeen,
    });
    if (document.overlay.isDirty()) this.post(document, { type: 'dirty', dirty: true });
  }

  /** Never rejects: a failure is recorded in `bootstrapError`. */
  private async bootstrapDocument(document: MaximusDocument, filePath: string): Promise<void> {
    try {
      // Cleanup of temp files left over from any previously interrupted save.
      void this.cleanupLeftovers(document, filePath);

      this.post(document, { type: 'indexing', state: 'start' });
      await this.buildIndex(document, (bytesRead, totalBytes, linesIndexed) => {
        this.post(document, { type: 'indexing', state: 'progress', bytesRead, totalBytes, linesIndexed });
      });
      document.reader = await FileReader.open(filePath, document.index);
      this.restoreBackup(document);
    } catch (err: any) {
      if (!document.disposed) document.bootstrapError = safeErrorMessage(err);
    }
  }

  /** (Re)builds the sparse index and records which file state it describes. */
  private async buildIndex(
    doc: MaximusDocument,
    onProgress?: (bytesRead: number, totalBytes: number, linesIndexed: number) => void
  ): Promise<void> {
    let lastPermille = -1;
    await parallelBuildIndex(doc.index, { workers: this.workerSetting() }, onProgress ? (p) => {
      const permille = p.totalBytes > 0 ? Math.floor((p.bytesRead / p.totalBytes) * 1000) : 0;
      if (permille === lastPermille && p.bytesRead < p.totalBytes) return;
      lastPermille = permille;
      onProgress(p.bytesRead, p.totalBytes, p.linesIndexed);
    } : undefined, doc.lifetime);
    await this.refreshIdentity(doc);
  }

  /**
   * Records what the file looks like now (a `stat` and a few small reads).
   * It runs in the background so that a save does not have to wait for it:
   * whoever needs `doc.identity`, or needs the file free of our handles,
   * awaits `doc.identityJob` first.
   */
  private refreshIdentity(doc: MaximusDocument): Promise<void> {
    const job: Promise<void> = identifyFile(doc.uri.fsPath, doc.index.eofOffset).then((id) => {
      if (doc.identityJob !== job) return; // a later one is on its way
      doc.identity = id;
      doc.identityJob = undefined;
    });
    doc.identityJob = job;
    return job;
  }

  /**
   * Re-applies the unsaved edits of a hot-exit backup — only when the file
   * is still the one they were made on (same size, and same modification
   * time or same content samples): edits are stored by line number and
   * would land on the wrong lines of a file that changed in the meantime.
   */
  private restoreBackup(doc: MaximusDocument): void {
    const backup = doc.pendingRestore;
    doc.pendingRestore = undefined;
    const id = doc.identity;
    if (!backup || !id) return;
    if (backup.size !== id.size) return;
    if (backup.mtimeMs !== id.mtimeMs && backup.digest !== id.digest) return;
    const total = doc.index.totalLines;
    for (const [line] of backup.overlay.patches) if (line >= total) return;
    for (const [line] of backup.overlay.insertions) if (line > total) return;
    for (const [, end] of backup.overlay.deletions) if (end > total) return;
    doc.overlay._restore(backup.overlay);
  }

  private async cleanupLeftovers(doc: MaximusDocument, filePath: string): Promise<void> {
    const paths = new Set<string>([filePath]);
    try { paths.add(await fs.promises.realpath(filePath)); } catch { /* */ }
    let deferred = 0;
    for (const p of paths) deferred += await cleanupOrphanTmp(p);
    if (deferred > 0 && !doc.disposed) {
      // Too recent to be sure nobody is writing them: look again once.
      doc.orphanTimer = setTimeout(() => {
        doc.orphanTimer = undefined;
        for (const p of paths) void cleanupOrphanTmp(p);
      }, ORPHAN_MIN_AGE_MS + 1000);
      doc.orphanTimer.unref?.();
    }
  }

  // ---- File hand-over around a rename ----------------------------------

  /**
   * Releases every handle this document holds on its file, right before a
   * temporary file is renamed over it. Reads issued from now on wait until
   * `reacquireFile`.
   */
  private async releaseFile(doc: MaximusDocument): Promise<SearchJob | undefined> {
    doc.closeGate();
    if (doc.identityJob) await doc.identityJob;
    let interrupted: SearchJob | undefined;
    const job = doc.search;
    if (job && job.started && !job.finished) {
      interrupted = job;
      job.abort.abort();
      await job.done;
    }
    if (doc.reader) {
      await doc.reader.close();
      doc.reader = undefined;
    }
    return interrupted;
  }

  /** Counterpart of `releaseFile`, once the index matches the file again. */
  private async reacquireFile(doc: MaximusDocument, resume?: SearchJob): Promise<void> {
    try {
      if (!doc.disposed && !doc.reader) doc.reader = await FileReader.open(doc.uri.fsPath, doc.index);
    } catch { /* the file is gone: nothing can be read anymore */ }
    void this.refreshIdentity(doc);
    doc.releaseGate();
    // A search cut short by the rename starts over on the new content,
    // under the same request id: the webview just sees it finish.
    if (resume && !doc.disposed && doc.search === resume) {
      this.startSearch(doc, resume.params, resume.requestId);
    }
  }

  // ---- Messages from the webview ---------------------------------------

  private async onMessage(doc: MaximusDocument, msg: any): Promise<void> {
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    if (doc.disposed) return;
    // Defense-in-depth: validate untrusted webview input at the boundary.
    // The webview is our own code under a strict CSP, but a compromised
    // renderer or buggy message must never crash the extension host or
    // trigger huge allocations. All checks here are O(1).
    const isIdx = (n: any): n is number => Number.isSafeInteger(n) && n >= 0;
    const isStr = (s: any, max: number): s is string => typeof s === 'string' && s.length <= max;
    const reqId = (v: any): number | undefined => (Number.isSafeInteger(v) ? v : undefined);
    // Cap a single edited line at 8 MiB. Beyond that the surgical-rewrite
    // bytes-aligned path stops being meaningful and a hostile sender could
    // cause the overlay Map to balloon RAM.
    const MAX_EDIT_LEN = 8 * 1024 * 1024;
    // Cap query/replacement strings; any real search needle is small.
    const MAX_QUERY_LEN = 64 * 1024;
    // A single editRange replacement (Enter on a huge selection, paste of
    // a multi-line string) — same cap as a line edit, but applied on the
    // raw replacement string before splitting.
    const MAX_REPLACEMENT_LEN = MAX_EDIT_LEN;
    // Lines per request: a webview asks for its visible window plus the
    // configured buffer (at most 2 x 10 000 lines).
    const MAX_LINES_PER_REQUEST = 1 << 16;

    switch (msg.type) {
      case 'requestLines': {
        // `start`/`end` are VIRTUAL line indices (post-overlay numbering).
        const { start, end } = msg;
        if (!isIdx(start) || !isIdx(end) || end < start || end - start > MAX_LINES_PER_REQUEST) return;
        await this.serveLines(doc, start, end, reqId(msg.requestId));
        break;
      }
      case 'edit': {
        // Single-line edit. `line` is VIRTUAL; `prev` is what the webview
        // had on that line.
        const { line, content, prev, rev } = msg;
        const valid = isIdx(line) && isStr(content, MAX_EDIT_LEN) && content.indexOf('\n') === -1 &&
          (prev === undefined || isStr(prev, MAX_EDIT_LEN));
        await doc.enqueueEdit(async () => {
          if (!this.admitEdit(doc, rev, undefined, valid)) return;
          await this.applyLineEdit(doc, line, content, prev, undefined);
        });
        break;
      }
      case 'editRange': {
        // Multi-line edit: replaces a virtual range by `replacement` (which
        // may itself contain newlines). Used for Enter (split), Backspace
        // at start of line / Delete at end (join), and Backspace / Delete
        // on a multi-line selection (full replace + line-count change).
        // `expectFrom` / `expectTo`: what the webview had on the first and
        // on the last line of the range (absent when it did not have them).
        const { fromLine, fromCol, toLine, toCol, replacement, expectFrom, expectTo, rev } = msg;
        const valid = isIdx(fromLine) && isIdx(toLine) && isIdx(fromCol) && isIdx(toCol) &&
          isStr(replacement, MAX_REPLACEMENT_LEN) &&
          (expectFrom === undefined || isStr(expectFrom, MAX_EDIT_LEN)) &&
          (expectTo === undefined || isStr(expectTo, MAX_EDIT_LEN)) &&
          (toLine > fromLine || (toLine === fromLine && toCol >= fromCol));
        const requestId = reqId(msg.requestId);
        await doc.enqueueEdit(async () => {
          if (!this.admitEdit(doc, rev, requestId, valid)) return;
          await this.applyRangeEdit(
            doc, fromLine, fromCol, toLine, toCol, replacement, requestId, expectFrom, expectTo);
        });
        break;
      }
      case 'search': {
        const { query, isRegex, caseSensitive, wholeWord } = msg;
        if (!isStr(query, MAX_QUERY_LEN)) return;
        this.startSearch(
          doc,
          { query, isRegex: !!isRegex, caseSensitive: !!caseSensitive, wholeWord: !!wholeWord },
          reqId(msg.requestId)
        );
        break;
      }
      case 'queryHitsRange': {
        const { lineFrom, lineTo } = msg;
        const requestId = reqId(msg.requestId);
        if (!isIdx(lineFrom) || !isIdx(lineTo) || lineTo < lineFrom) {
          this.post(doc, { type: 'hitsRange', requestId, hits: [] });
          break;
        }
        const hits = doc.hits ? doc.hits.hitsInRange(lineFrom, lineTo) : [];
        this.post(doc, { type: 'hitsRange', requestId, lineFrom, lineTo, hits });
        break;
      }
      case 'queryHitNav': {
        // direction: 'first'|'last'|'next'|'prev'|'index'|'atOrAfter'
        const { direction, currentIndex, line, column } = msg;
        const requestId = reqId(msg.requestId);
        const s = doc.hits;
        if (!s || s.count === 0) {
          this.post(doc, { type: 'hitNav', requestId, hit: null, total: 0 });
          break;
        }
        const cur = Number.isSafeInteger(currentIndex) ? currentIndex as number : -1;
        let idx = -1;
        switch (direction) {
          case 'first': idx = 0; break;
          case 'last': idx = s.count - 1; break;
          case 'next':
            idx = cur >= 0 ? (cur + 1) % s.count : 0;
            break;
          case 'prev':
            idx = cur >= 0 ? (cur - 1 + s.count) % s.count : s.count - 1;
            break;
          case 'index':
            idx = Math.max(0, Math.min(s.count - 1, cur));
            break;
          case 'atOrAfter':
            idx = s.firstAtOrAfter(isIdx(line) ? line : 0, isIdx(column) ? column : 0);
            if (idx < 0) idx = 0;
            break;
          default: idx = 0;
        }
        const hit = s.at(idx);
        this.post(doc, { type: 'hitNav', requestId, hit, total: s.count, truncated: s.truncated });
        break;
      }
      case 'cancelSearch': {
        if (doc.search) doc.search.abort.abort();
        break;
      }
      case 'confirmReplaceAll':
      case 'replaceAll': {
        // Native VS Code confirmation (window.confirm is disabled in
        // webviews). Both message types go through it: rewriting the file
        // is never started on the word of the webview alone.
        const { query, replacement, isRegex, caseSensitive, wholeWord } = msg;
        if (!isStr(query, MAX_QUERY_LEN) || !isStr(replacement, MAX_QUERY_LEN) || query.length === 0) {
          this.post(doc, msg.type === 'replaceAll'
            ? { type: 'replaceError', message: 'Invalid query or replacement.' }
            : { type: 'replaceCancelled' });
          break;
        }
        const choice = await vscode.window.showWarningMessage(
          `Replace all occurrences of “${ellipsize(query)}” with “${ellipsize(replacement)}” in the entire file?`,
          { modal: true, detail: 'The operation rewrites the file on disk (streaming, low RAM).' },
          'Replace All'
        );
        if (choice !== 'Replace All' || doc.disposed) {
          this.post(doc, { type: 'replaceCancelled' });
          break;
        }
        await doc.enqueue(() => this.runReplaceAll(doc, {
          query,
          replacement,
          isRegex: !!isRegex,
          caseSensitive: !!caseSensitive,
          wholeWord: !!wholeWord,
        }));
        break;
      }
      case 'save': {
        // Delegate to VS Code: the standard command will call our
        // saveCustomDocument() then clear the white "modified" dot.
        try {
          await vscode.commands.executeCommand('workbench.action.files.save');
        } catch (e: any) {
          this.post(doc, { type: 'error', message: 'Save failed: ' + safeErrorMessage(e) });
        }
        break;
      }
    }
  }

  /** Answers a `requestLines`. Not queued behind long operations: only
   *  behind the edits the webview sent before it. */
  private async serveLines(
    doc: MaximusDocument,
    start: number,
    end: number,
    requestId: number | undefined
  ): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
      await doc.editsApplied;
      while (doc.gate) await doc.gate;
      const reader = doc.reader;
      if (!reader || doc.disposed) return;
      try {
        // Taken before the read, like the lines themselves: one consistent
        // picture of the document.
        const total = doc.index.totalLines;
        const totalLines = doc.overlay.virtualLineCount(total);
        const lines = await doc.overlay.applyToVirtualRange(
          start, end, total,
          (origStart, count) => reader.readLines(origStart, origStart + count)
        );
        this.post(doc, { type: 'lines', requestId, start, lines, totalLines });
        return;
      } catch (e) {
        // The reader was closed under us (a save reached its rename):
        // wait for the file to be back and read again.
        if (!reader.closed) throw e;
      }
    }
  }

  /** Raw orig line (no overlay). Refuses lines that are only partially
   *  loaded: an edit built from them would destroy what is not shown. */
  private async readOrigLineStrict(doc: MaximusDocument, origLine: number): Promise<string> {
    if (!doc.reader) return '';
    const r = await doc.reader.readLine(origLine);
    if (!r) return '';
    if (r.truncated) throw new PartialLineError(r.text);
    return r.text;
  }

  /**
   * First thing done, inside the queue, with an edit sent by the webview:
   * is it about the document as it is now, and well-formed?
   */
  private admitEdit(doc: MaximusDocument, rev: unknown, requestId: number | undefined, valid: boolean): boolean {
    doc.editsSeen++;
    if (doc.disposed) return false;
    if (rev !== doc.rev) {
      // Computed before the webview learned of a change made here (an
      // undo, a revert, a refused edit…): it describes lines that have
      // changed or moved since. Not applied; the view reloads.
      this.resync(doc, requestId);
      return false;
    }
    if (!valid) {
      this.refuseEdit(doc, requestId, 'This edit could not be applied (invalid or too large).');
      return false;
    }
    return true;
  }

  /**
   * Turns down an edit of the webview: nothing is applied. The webview
   * shows that edit already and may have sent others on top of it, so the
   * revision moves on — none of those is applied either — and the view
   * goes back to the real state.
   */
  private refuseEdit(doc: MaximusDocument, requestId: number | undefined, message?: string): void {
    if (doc.disposed) return;
    doc.rev++;
    if (message !== undefined) this.post(doc, { type: 'error', message });
    this.resync(doc, requestId);
  }

  /**
   * Makes the webview drop what it assumed and reload the real state.
   * `requestId` names the `editRange` this is the answer to, if any (every
   * `editRange` gets exactly one answer carrying its id).
   */
  private resync(doc: MaximusDocument, requestId?: number, caret?: { line: number; col: number }): void {
    this.post(doc, {
      type: 'editRangeApplied',
      requestId,
      undone: true,
      totalLines: doc.overlay.virtualLineCount(doc.index.totalLines),
      caretLine: caret ? caret.line : undefined,
      caretCol: caret ? caret.col : undefined,
      rev: doc.rev, seen: doc.editsSeen,
    });
    this.post(doc, { type: 'dirty', dirty: doc.overlay.isDirty() });
  }

  /**
   * Registers the edit that was just applied. `undo` and `redo` run inside
   * the document queue. Each returns `false` — having changed nothing —
   * when the step no longer applies to the document as it is now, and
   * otherwise the function that tells the webview what changed.
   */
  private record(
    doc: MaximusDocument,
    label: string,
    undo: () => Promise<StepOutcome> | StepOutcome,
    redo: () => Promise<StepOutcome> | StepOutcome
  ): void {
    const guarded = (apply: () => Promise<StepOutcome> | StepOutcome) => async (): Promise<void> => {
      if (doc.disposed) return;
      try {
        const tell = await apply();
        if (tell) {
          // The webview did not make this change: what it sent meanwhile
          // was computed without it.
          doc.rev++;
          tell();
        } else {
          this.post(doc, {
            type: 'error',
            message: 'This change can no longer be undone or redone: the file was saved or reloaded since.',
          });
          this.resync(doc);
        }
      } catch (e) {
        // Should not happen. Whatever state the step left behind, the
        // older steps were recorded against another one: drop them all.
        doc.forgetHistory();
        doc.rev++;
        this.post(doc, { type: 'error', message: 'Undo failed: ' + safeErrorMessage(e) });
        this.resync(doc);
      }
      this.post(doc, { type: 'dirty', dirty: doc.overlay.isDirty() });
      doc.flagModified();
    };
    doc.recordEdit({ undo: guarded(undo), redo: guarded(redo) }, label);
  }

  /** Content of an orig line on disk; `undefined` when it cannot be told
   *  (file unavailable, line only partially loaded, no such line). */
  private async diskLine(doc: MaximusDocument, origLine: number): Promise<string | undefined> {
    const reader = doc.reader;
    if (!reader) return undefined;
    try {
      const r = await reader.readLine(origLine);
      return r && !r.truncated ? r.text : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Undo/redo of an edit of orig line `origLine`: gives it the content
   * `to`, provided it still holds `from` (what the step left there). When
   * `to` is what the file holds, the line simply stops being edited.
   */
  private async swapOrigLine(doc: MaximusDocument, origLine: number, from: string, to: string): Promise<boolean> {
    if (doc.overlay.isDeleted(origLine)) return false;
    const onDisk = await this.diskLine(doc, origLine);
    const current = doc.overlay.hasPatch(origLine) ? doc.overlay.getPatch(origLine) : onDisk;
    if (current !== from) return false;
    if (onDisk === to) doc.overlay.clearPatch(origLine);
    else doc.overlay.setLine(origLine, to);
    return true;
  }

  /**
   * Sets the content of virtual line `line`. Runs inside the document
   * queue. `expected`, when given, is what the webview had on that line.
   * When `rangeReply` is given the edit came in as a single-line
   * `editRange` and is acknowledged as such.
   */
  private async applyLineEdit(
    doc: MaximusDocument,
    line: number,
    content: string,
    expected: string | undefined,
    rangeReply: { requestId: number | undefined; caretCol: number } | undefined,
    currentText?: string
  ): Promise<void> {
    const requestId = rangeReply ? rangeReply.requestId : undefined;
    const total = doc.index.totalLines;
    const pos = doc.overlay.virtualToOrig(line, total);
    if (!pos) {
      // The webview edited a line that does not exist.
      this.refuseEdit(doc, requestId);
      return;
    }
    const label = 'Edit line ' + (line + 1);
    const refresh = () => this.post(doc, { type: 'invalidate', line, rev: doc.rev, seen: doc.editsSeen });

    if (pos.insertOffset === -1) {
      // Modifying an orig line: classic patch with undo support.
      const origLine = pos.origLine;
      let prev: string;
      try {
        if (doc.overlay.hasPatch(origLine)) prev = doc.overlay.getPatch(origLine)!;
        else if (currentText !== undefined) prev = currentText; // just read by the caller
        else prev = await this.readOrigLineStrict(doc, origLine);
      } catch (e) {
        // Too long to be edited here.
        this.refuseEdit(doc, requestId, safeErrorMessage(e));
        return;
      }
      if (expected !== undefined && expected !== prev) {
        // Not the line the webview was showing.
        this.refuseEdit(doc, requestId);
        return;
      }
      doc.overlay.setLine(origLine, content);
      // The line is addressed by its number in the file: undo and redo stay
      // possible after a save as long as no line was added or removed, and
      // the line still holds what this edit left there.
      const lineEpoch = doc.lineEpoch;
      const overlayEpoch = doc.overlayEpoch;
      const swap = async (from: string, to: string): Promise<StepOutcome> => {
        if (doc.lineEpoch !== lineEpoch) return false;
        if (!(await this.swapOrigLine(doc, origLine, from, to))) return false;
        // Same overlay as when the edit was made: same line number.
        if (doc.overlayEpoch === overlayEpoch) return refresh;
        if (!doc.overlay.hasStructure()) {
          return () => this.post(doc, { type: 'invalidate', line: origLine, rev: doc.rev, seen: doc.editsSeen });
        }
        return () => this.resync(doc);
      };
      this.record(doc, label, () => swap(content, prev), () => swap(prev, content));
    } else {
      // Modifying an inserted line in place.
      const origLine = pos.origLine;
      const offset = pos.insertOffset;
      const prev = doc.overlay.getInsertedLine(origLine, offset);
      if (prev === undefined || (expected !== undefined && expected !== prev)) {
        this.refuseEdit(doc, requestId);
        return;
      }
      doc.overlay.setInsertedLine(origLine, offset, content);
      // An inserted line only exists in the overlay: once saved it is an
      // ordinary line of the file and this step no longer applies.
      const overlayEpoch = doc.overlayEpoch;
      const swap = (from: string, to: string): StepOutcome => {
        if (doc.overlayEpoch !== overlayEpoch) return false;
        if (doc.overlay.getInsertedLine(origLine, offset) !== from) return false;
        doc.overlay.setInsertedLine(origLine, offset, to);
        return refresh;
      };
      this.record(doc, label, () => swap(content, prev), () => swap(prev, content));
    }

    if (rangeReply) {
      this.post(doc, {
        type: 'editRangeApplied',
        requestId,
        undone: false,
        totalLines: doc.overlay.virtualLineCount(total),
        caretLine: line,
        caretCol: rangeReply.caretCol,
        fromLine: line,
        rev: doc.rev, seen: doc.editsSeen,
      });
    }
    this.post(doc, { type: 'dirty', dirty: true });
    doc.flagModified();
  }

  /** Applies an `editRange`. Runs inside the document queue. Always answers
   *  with one `editRangeApplied` carrying `requestId`. */
  private async applyRangeEdit(
    doc: MaximusDocument,
    fromLine: number, fromCol: number,
    toLine: number, toCol: number,
    replacement: string,
    requestId: number | undefined,
    expectFrom: string | undefined,
    expectTo: string | undefined
  ): Promise<void> {
    const total = doc.index.totalLines;
    const readOrig = (origLine: number) => this.readOrigLineStrict(doc, origLine);
    if (toLine >= doc.overlay.virtualLineCount(total)) {
      // Past the end: the webview had not caught up with a shorter file.
      this.refuseEdit(doc, requestId);
      return;
    }

    if (fromLine === toLine && replacement.indexOf('\n') === -1) {
      // The line count does not change: this is a plain line edit, whose
      // undo step survives a save.
      let text: string | undefined;
      try {
        text = await doc.overlay.readVirtualLine(fromLine, total, readOrig);
      } catch (e) {
        if (!(e instanceof PartialLineError)) {
          this.refuseEdit(doc, requestId, 'Edit failed: ' + safeErrorMessage(e));
          return;
        }
        // Too long to be loaded: it can only be replaced as a whole, which
        // the general case below knows how to check and to undo.
      }
      if (text !== undefined) {
        if (expectFrom !== undefined && expectFrom !== text) {
          this.refuseEdit(doc, requestId);
          return;
        }
        const before = text.slice(0, Math.min(fromCol, text.length));
        const after = text.slice(Math.min(toCol, text.length));
        await this.applyLineEdit(doc, fromLine, before + replacement + after, undefined, {
          requestId,
          caretCol: before.length + replacement.length,
        }, text);
        return;
      }
    }

    let result: RangeEditResult;
    try {
      result = await doc.overlay.replaceVirtualRange(
        total, fromLine, fromCol, toLine, toCol, replacement, readOrig,
        { from: expectFrom, to: expectTo }
      );
    } catch (e) {
      // Nothing was changed.
      this.refuseEdit(doc, requestId, e instanceof StaleRangeError ? undefined : 'Edit failed: ' + safeErrorMessage(e));
      return;
    }
    // Undo/redo restore the touched part of the overlay — O(size of the
    // edit), and only meaningful while that overlay has not been saved.
    const overlayEpoch = doc.overlayEpoch;
    this.record(
      doc,
      'Edit range',
      () => {
        if (doc.overlayEpoch !== overlayEpoch) return false;
        doc.overlay.restoreDelta(result.before);
        // Back to where the edit started.
        return () => this.resync(doc, undefined, { line: fromLine, col: result.startCol });
      },
      () => {
        if (doc.overlayEpoch !== overlayEpoch) return false;
        doc.overlay.restoreDelta(result.after);
        // Not an answer to a request of the webview: it has to reload.
        return () => this.post(doc, {
          type: 'editRangeApplied', undone: false, resync: true,
          totalLines: doc.overlay.virtualLineCount(doc.index.totalLines),
          caretLine: result.caretLine, caretCol: result.caretCol,
          rev: doc.rev, seen: doc.editsSeen,
        });
      }
    );
    this.post(doc, {
      type: 'editRangeApplied',
      requestId,
      undone: false,
      totalLines: doc.overlay.virtualLineCount(total),
      caretLine: result.caretLine,
      caretCol: result.caretCol,
      fromLine,
      rev: doc.rev, seen: doc.editsSeen,
    });
    this.post(doc, { type: 'dirty', dirty: true });
    doc.flagModified();
  }

  // ---- Search -----------------------------------------------------------

  private startSearch(doc: MaximusDocument, params: SearchParams, requestId: number | undefined): void {
    if (doc.search) doc.search.abort.abort();
    doc.hits = undefined; // free the previous store
    const abort = new AbortFlag();
    const job: SearchJob = { abort, params, requestId, done: Promise.resolve(), started: false, finished: false };
    doc.search = job;

    let lastSearchPermille = -1;
    let lastCountReport = 0;
    job.done = (async () => {
      try {
        // Never open the file while it is being replaced on disk.
        while (doc.gate) await doc.gate;
        if (abort.aborted || doc.disposed) return;
        job.started = true;
        const store = await parallelSearch(
          doc.uri.fsPath,
          doc.index,
          { ...params, workers: this.workerSetting() },
          (totalSoFar) => {
            if (abort.aborted) return;
            // Stream only the counter (hits live extension-side and are
            // queried on demand by the webview).
            const now = Date.now();
            if (now - lastCountReport < 80) return;
            lastCountReport = now;
            this.post(doc, { type: 'searchCount', requestId, count: totalSoFar });
          },
          (br, total) => {
            if (abort.aborted) return;
            const permille = total > 0 ? Math.floor((br / total) * 1000) : 0;
            if (permille === lastSearchPermille && br < total) return;
            lastSearchPermille = permille;
            this.post(doc, { type: 'searchProgress', requestId, bytesRead: br, totalBytes: total });
          },
          abort
        );
        if (abort.aborted || doc.search !== job) return;
        doc.hits = store;
        this.post(doc, {
          type: 'searchDone',
          requestId,
          totalHits: store.count,
          truncated: store.truncated,
        });
      } catch (e: any) {
        if (abort.aborted || isAbortError(e)) return;
        this.post(doc, { type: 'error', message: 'Search failed: ' + safeErrorMessage(e) });
        // Unstick the progress bar of the webview.
        this.post(doc, { type: 'searchDone', requestId, totalHits: 0 });
      } finally {
        job.finished = true;
      }
    })();
  }

  // ---- Replace All ------------------------------------------------------

  /** Runs inside the document queue. */
  private async runReplaceAll(
    doc: MaximusDocument,
    opts: { query: string; replacement: string; isRegex: boolean; caseSensitive: boolean; wholeWord: boolean }
  ): Promise<void> {
    if (doc.disposed) return;
    // Any unsaved edit in the overlay would be overwritten by the
    // file rewrite on disk. We reject to avoid losing user changes.
    if (doc.overlay.isDirty()) {
      this.post(doc, {
        type: 'replaceError',
        message: 'Save your pending changes (Ctrl+S) before running Replace All.',
      });
      return;
    }
    let released = false;
    try {
      // The reader stays open while the worker writes the new content to a
      // .maximus-tmp-* file (the original is not modified until the rename
      // happens): requestLines arriving during the operation keep being
      // served. It is only released for the rename itself.
      let lastReplacePermille = -1;
      let lastReplaceCount = -1;
      const linesBefore = doc.index.totalLines;
      // First sign of life: the webview blocks editing from here on.
      this.post(doc, { type: 'replaceProgress', bytesProcessed: 0, totalBytes: doc.index.totalBytes, replacements: 0 });
      const result = await replaceAllInFile(doc.uri.fsPath, doc.index, opts, {
        onProgress: (br, total, repl) => {
          const permille = total > 0 ? Math.floor((br / total) * 1000) : 0;
          if (permille === lastReplacePermille && repl === lastReplaceCount && br < total) return;
          lastReplacePermille = permille;
          lastReplaceCount = repl;
          this.post(doc, { type: 'replaceProgress', bytesProcessed: br, totalBytes: total, replacements: repl });
        },
        beforeCommit: async () => {
          released = true;
          // The webview starts its search again by itself once the replace
          // is done: no need to resume the one we interrupt here.
          await this.releaseFile(doc);
        },
        abort: doc.lifetime,
        durable: this.durableSetting(),
      });
      if (result.changed) {
        doc.hits = undefined; // they describe the old content
        // Undo steps that restore a piece of overlay were recorded against
        // the previous content of the file, and so was whatever the webview
        // sent in the meantime.
        doc.overlayEpoch++;
        doc.rev++;
      }
      if (result.totalLines !== linesBefore) doc.lineEpoch++;
      this.post(doc, {
        type: 'replaceDone',
        replacements: result.replacements,
        totalLines: result.totalLines,
        totalBytes: result.totalBytes,
        rev: doc.rev, seen: doc.editsSeen,
      });
    } catch (e: any) {
      if (!doc.disposed) this.post(doc, { type: 'replaceError', message: describeError(e) });
    } finally {
      // Reopen the file even on error so the editor stays usable.
      if (released) await this.reacquireFile(doc);
    }
  }

  // ---- Save / Backup / Revert ------------------------------------------

  async saveCustomDocument(doc: MaximusDocument, _token: vscode.CancellationToken): Promise<void> {
    // VS Code may call this several times in a row (Ctrl+S reaches both the
    // workbench and the webview): the calls line up, and the later ones
    // find nothing left to save.
    return this.queueSave(doc, () => this.saveNow(doc));
  }

  /** Queues a save (`write`) and what must follow it. */
  private queueSave(doc: MaximusDocument, write: () => Promise<void>): Promise<void> {
    const call = ++doc.saveCalls;
    let succeeded = false;
    const saved = doc.enqueue(async () => {
      await write();
      succeeded = true;
      doc.saveResolved();
    });
    // VS Code takes its position in the undo stack *when it receives our
    // answer* as the saved state. Whatever is queued behind this save (a
    // keystroke typed while it was running) must therefore reach it after
    // that answer has been processed, or it would be counted as saved.
    void doc.enqueue(async () => {
      if (!succeeded) return;
      doc.saveSettled(call, await this.afterReply());
      doc.flagModified();
    });
    return saved;
  }

  /**
   * Resolves once VS Code has processed everything sent to it so far — in
   * particular the answer to a save. `false` when that could not be
   * confirmed in time.
   */
  private afterReply(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      // Let the pending answer leave first, then make one round trip.
      setImmediate(() => {
        const timer = setTimeout(() => resolve(false), 2000);
        const done = () => { clearTimeout(timer); resolve(true); };
        vscode.commands.executeCommand('noop').then(done, done);
      });
    });
  }

  /** Runs inside the document queue. */
  private async saveNow(doc: MaximusDocument): Promise<void> {
    if (!doc.overlay.isDirty()) return;
    const filePath = doc.uri.fsPath;
    this.post(doc, { type: 'saveStart', totalBytes: doc.index.totalBytes });
    let released = false;
    let interrupted: SearchJob | undefined;
    try {
      await this.checkDiskBeforeSave(doc);
      // The reader stays open while the new content is written next to the
      // file: scrolling keeps working during a long save. It is released
      // only for the rename (and not at all for an in-place save).
      const saveResult = await doc.overlay.save(
        filePath,
        doc.index,
        (br, total) => this.broadcastSaveProgress(doc, br, total),
        {
          beforeCommit: async () => {
            released = true;
            interrupted = await this.releaseFile(doc);
          },
          durable: this.durableSetting(),
        }
      );
      // From here on the file holds the edits.
      doc.overlay.reset();
      doc.overlayEpoch++;
      if (saveResult.inPlace) {
        // Fast path: no byte moved → the index is still valid, skip
        // reindexing.
        void this.refreshIdentity(doc);
      } else {
        const shifts = saveResult.shifts;
        if (shifts === null || shifts.some((s) => s.deltaLines !== 0)) doc.lineEpoch++;
        // Patch the index in place rather than reindexing everything
        // (saves several seconds on 30 GB) — also when lines were added or
        // removed. A full rebuild only happens when the patched index
        // would be degraded, or when the file grew behind our back.
        const patched = shifts !== null &&
          patchSparseIndex(doc.index, shifts, saveResult.newSize, saveResult.endsWithNewline);
        if (!patched) await this.reindexAfterWrite(doc);
      }
    } catch (e: any) {
      if (released) await this.reacquireFile(doc, interrupted);
      this.post(doc, { type: 'saveError', message: describeError(e) });
      throw e;
    }
    if (released) await this.reacquireFile(doc, interrupted);
    // `rev` unchanged means: the document reads exactly as before, it is
    // just on disk now.
    this.post(doc, {
      type: 'saved',
      totalLines: doc.index.totalLines,
      totalBytes: doc.index.totalBytes,
      rev: doc.rev, seen: doc.editsSeen,
    });
  }

  /**
   * Full rebuild of the index after the file was rewritten. The save
   * itself has succeeded at this point, so a failure here must not be
   * reported as a failed save: the index is emptied (never left describing
   * the previous content) and the user is told to reopen the file.
   */
  private async reindexAfterWrite(doc: MaximusDocument): Promise<void> {
    this.post(doc, { type: 'saveStage', stage: 'reindex' });
    doc.rev++; // what comes back from disk may be more than what was shown
    try {
      await this.buildIndex(doc);
    } catch (e) {
      doc.index.reset();
      if (!doc.disposed) {
        this.post(doc, {
          type: 'error',
          message: 'The file was saved, but could not be read back (' + safeErrorMessage(e) + '). Reopen it.',
        });
      }
    }
  }

  /**
   * The index — and with it every line number the pending edits refer to —
   * describes the file as it was when it was opened. Before writing, make
   * sure that file is still there in that shape.
   */
  private async checkDiskBeforeSave(doc: MaximusDocument): Promise<void> {
    if (doc.identityJob) await doc.identityJob;
    const st = await fs.promises.stat(doc.uri.fsPath);
    if (st.size < doc.index.eofOffset) throw new Error(CHANGED_ON_DISK);
    // Growing is fine (a log still being written); anything else is not.
    if (doc.identity && !(await stillDescribes(doc.uri.fsPath, doc.identity, st))) throw new Error(CHANGED_ON_DISK);
    if (st.size > doc.index.eofOffset && doc.index.hasTrailingLine) {
      // The file grew (a log being written) and its last line was still
      // unfinished when we indexed it. If that very line was edited, the
      // edit was made on half a line: writing it would throw away what
      // the other program has added to it since.
      const last = doc.index.totalLines - 1;
      if (doc.overlay.hasPatch(last) || doc.overlay.isDeleted(last)) throw new Error(CHANGED_ON_DISK);
      // Otherwise take the completed line into account so that nothing is
      // written in the middle of it.
      this.post(doc, { type: 'saveStage', stage: 'reindex' });
      await this.reloadIndex(doc);
    }
  }

  /** Rebuilds the index from the current content of the file. */
  private async reloadIndex(doc: MaximusDocument): Promise<void> {
    const interrupted = await this.releaseFile(doc);
    doc.rev++;
    try {
      await this.buildIndex(doc);
      doc.lineEpoch++;
      doc.hits = undefined;
    } finally {
      await this.reacquireFile(doc, interrupted);
    }
  }

  private _saveProgressGate = new WeakMap<MaximusDocument, number>();
  private broadcastSaveProgress(doc: MaximusDocument, bytesProcessed: number, totalBytes: number) {
    const permille = totalBytes > 0 ? Math.floor((bytesProcessed / totalBytes) * 1000) : 0;
    const last = this._saveProgressGate.get(doc) ?? -1;
    if (permille === last && bytesProcessed < totalBytes) return;
    this._saveProgressGate.set(doc, bytesProcessed >= totalBytes ? -1 : permille);
    this.post(doc, { type: 'saveProgress', bytesProcessed, totalBytes });
  }

  async saveCustomDocumentAs(
    doc: MaximusDocument,
    destination: vscode.Uri,
    _token: vscode.CancellationToken
  ): Promise<void> {
    return this.queueSave(doc, async () => {
      if (doc.bootstrap) await doc.bootstrap;
      const source = doc.uri.fsPath;
      const dest = destination.fsPath;
      if (await isSameFile(source, dest)) {
        // "Save As" onto the file itself is a plain save.
        await this.saveNow(doc);
        return;
      }
      await this.checkDiskBeforeSave(doc);
      // Same surgical binary copy as a save, written to the destination:
      // the bytes of every untouched line are preserved exactly.
      await doc.overlay.save(source, doc.index, undefined, { destination: dest, durable: this.durableSetting() });
      // The edits now live in the copy, which VS Code opens in place of
      // this document. It regards this one as saved: go back to what its
      // own file holds, as VS Code does for text files.
      doc.overlay.reset();
      doc.overlayEpoch++;
      doc.rev++;
      this.resync(doc);
    });
  }

  async revertCustomDocument(doc: MaximusDocument, _token: vscode.CancellationToken): Promise<void> {
    // VS Code has already rewound its undo stack when it calls this.
    doc.reverted();
    return doc.enqueue(async () => {
      if (doc.bootstrap) await doc.bootstrap;
      doc.overlay.reset();
      doc.overlayEpoch++;
      doc.rev++;
      doc.historyReverted();
      // Reverting means "show what is on disk": if the file changed there
      // since it was indexed, pick the new content up.
      try {
        if (doc.identityJob) await doc.identityJob;
        const st = await fs.promises.stat(doc.uri.fsPath);
        const id = doc.identity;
        if (!id || st.size !== id.size || st.mtimeMs !== id.mtimeMs) await this.reloadIndex(doc);
      } catch { /* file unreachable: keep what we have */ }
      this.resync(doc);
    });
  }

  async backupCustomDocument(
    doc: MaximusDocument,
    context: vscode.CustomDocumentBackupContext,
    _token: vscode.CancellationToken
  ): Promise<vscode.CustomDocumentBackup> {
    const dest = context.destination.fsPath;
    if (doc.identityJob) await doc.identityJob;
    // Cost: O(number of edits) — deleted lines are stored as ranges.
    const data = JSON.stringify({
      v: 2,
      size: doc.identity ? doc.identity.size : -1,
      mtimeMs: doc.identity ? doc.identity.mtimeMs : -1,
      digest: doc.identity ? doc.identity.digest : '',
      overlay: doc.overlay._snapshot(),
    });
    // The parent folder of the suggested destination may not exist yet.
    await fs.promises.mkdir(path.dirname(dest), { recursive: true });
    await fs.promises.writeFile(dest, data, 'utf8');
    return {
      id: context.destination.toString(),
      delete: async () => {
        try { await fs.promises.unlink(dest); } catch { /* */ }
      },
    };
  }

  private renderHtml(webview: vscode.Webview, filePath: string, bufferLines: number): string {
    const mediaUri = vscode.Uri.joinPath(this.context.extensionUri, 'media');
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(mediaUri, 'main.js'));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(mediaUri, 'main.css'));
    const hljsCss = webview.asWebviewUri(vscode.Uri.joinPath(mediaUri, 'highlight.css'));
    const hljsJs = webview.asWebviewUri(vscode.Uri.joinPath(mediaUri, 'highlight.min.js'));
    const nonce = getNonce();
    const csp =
      `default-src 'none'; ` +
      `style-src ${webview.cspSource} 'unsafe-inline'; ` +
      `script-src 'nonce-${nonce}'; ` +
      `font-src ${webview.cspSource};`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <link rel="stylesheet" href="${styleUri}" />
  <link rel="stylesheet" href="${hljsCss}" />
  <title>${escapeHtml(path.basename(filePath))}</title>
</head>
<body>
  <div id="toolbar">
    <span id="status">Indexing…</span>
    <span id="dirty"></span>
    <span id="saveIndicator" class="hidden"><span class="spinner"></span><span id="saveLabel">Saving…</span></span>
    <button id="saveBtn" title="Ctrl+S">Save</button>
  </div>
  <div id="progressBar" class="indeterminate">
    <div id="progressFill"></div>
    <div id="progressLabel">Indexing…</div>
  </div>
  <div id="searchBar" class="hidden">
    <div id="searchRow">
      <input id="searchInput" type="text" placeholder="Search…" />
      <label><input type="checkbox" id="caseSensitive" /> Aa</label>
      <label><input type="checkbox" id="wholeWord" /> &#10214;W&#10215;</label>
      <label><input type="checkbox" id="isRegex" /> .*</label>
      <span id="searchCount"></span>
      <button id="prevHit" title="Shift+Enter">&#9650;</button>
      <button id="nextHit" title="Enter">&#9660;</button>
      <button id="closeSearch" title="Esc">&#10005;</button>
    </div>
    <div id="searchProgressBar" class="mxs-mini-bar hidden">
      <div class="mxs-mini-fill"></div>
      <div class="mxs-mini-label">Searching… 0.0%</div>
    </div>
    <div id="replaceRow" class="hidden">
      <input id="replaceInput" type="text" placeholder="Replace with…" />
      <button id="replaceAllBtn" title="Replace All">Replace All</button>
      <span id="replaceProgress"></span>
    </div>
    <div id="replaceProgressBar" class="mxs-mini-bar hidden">
      <div class="mxs-mini-fill"></div>
      <div class="mxs-mini-label">Replacing… 0.0%</div>
    </div>
  </div>
  <div id="gotoBar" class="hidden">
    <input id="gotoInput" type="text" inputmode="numeric" placeholder="Go to line (1 - …)" />
    <span id="gotoHint"></span>
    <button id="closeGoto" title="Esc">&#10005;</button>
  </div>
  <div id="replaceLockBanner">
    <span class="spinner"></span>
    <span>Replace in progress&nbsp;— editing temporarily disabled to avoid conflicts. Search, navigation and scrolling remain available.</span>
  </div>
  <div id="viewport" tabindex="0">
    <div id="spacer"></div>
    <div id="rendered"></div>
  </div>
  <script nonce="${nonce}">window.HFV_CONFIG = { bufferLines: ${Number.isFinite(bufferLines) ? Math.max(0, Math.min(10000, Math.floor(bufferLines))) : 20} };</script>
  <script nonce="${nonce}" src="${hljsJs}"></script>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

function detectLanguage(filePath: string): string {
  const base = path.basename(filePath).toLowerCase();
  // Filename-only matches (no extension).
  if (base === 'dockerfile' || base.endsWith('.dockerfile')) return 'dockerfile';
  if (base === 'makefile' || base === 'gnumakefile') return 'makefile';
  if (base === 'cmakelists.txt') return 'cmake';

  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    // Delimited (custom renderer in media/main.js)
    '.csv': 'csv',
    '.tsv': 'tsv',
    '.psv': 'psv',
    // Data / config
    '.json': 'json',
    '.json5': 'json',
    '.jsonl': 'json',
    '.ndjson': 'json',
    '.geojson': 'json',
    '.har': 'json',
    '.yaml': 'yaml',
    '.yml': 'yaml',
    '.toml': 'ini',
    '.ini': 'ini',
    '.conf': 'ini',
    '.cfg': 'ini',
    '.properties': 'properties',
    '.env': 'properties',
    '.xml': 'xml',
    '.html': 'xml',
    '.htm': 'xml',
    '.svg': 'xml',
    '.xhtml': 'xml',
    '.xsl': 'xml',
    '.xsd': 'xml',
    '.rss': 'xml',
    '.atom': 'xml',
    '.plist': 'xml',
    '.md': 'markdown',
    '.markdown': 'markdown',
    '.diff': 'diff',
    '.patch': 'diff',
    // Query / shell
    '.sql': 'sql',
    '.sh': 'bash',
    '.bash': 'bash',
    '.zsh': 'bash',
    '.ksh': 'bash',
    '.ps1': 'powershell',
    '.psm1': 'powershell',
    // Web / styling
    '.css': 'css',
    '.scss': 'scss',
    '.sass': 'scss',
    '.less': 'less',
    // Programming
    '.js': 'javascript',
    '.mjs': 'javascript',
    '.cjs': 'javascript',
    '.jsx': 'javascript',
    '.ts': 'typescript',
    '.tsx': 'typescript',
    '.py': 'python',
    '.pyw': 'python',
    '.java': 'java',
    '.kt': 'kotlin',
    '.kts': 'kotlin',
    '.scala': 'scala',
    '.go': 'go',
    '.rs': 'rust',
    '.c': 'c',
    '.h': 'c',
    '.cpp': 'cpp',
    '.cxx': 'cpp',
    '.cc': 'cpp',
    '.hpp': 'cpp',
    '.hh': 'cpp',
    '.cs': 'csharp',
    '.swift': 'swift',
    '.m': 'objectivec',
    '.mm': 'objectivec',
    '.php': 'php',
    '.rb': 'ruby',
    '.pl': 'perl',
    '.pm': 'perl',
    '.lua': 'lua',
    '.r': 'r',
    '.dart': 'dart',
    '.groovy': 'groovy',
    '.gradle': 'groovy',
    // Plain
    '.log': 'plaintext',
    '.txt': 'plaintext',
    '.text': 'plaintext',
    '.huge': 'plaintext',
  };
  return map[ext] ?? 'plaintext';
}

/**
 * Reads and validates a hot-exit backup. Anything unexpected — unknown
 * format, wrong types, out-of-range numbers — yields `undefined`: a backup
 * is never applied on trust.
 */
async function readBackup(backupId: string): Promise<BackupFile | undefined> {
  try {
    const raw = await fs.promises.readFile(vscode.Uri.parse(backupId).fsPath, 'utf8');
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || data.v !== 2) return undefined;
    const isLine = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
    if (!isLine(data.size) || typeof data.mtimeMs !== 'number' || !Number.isFinite(data.mtimeMs)) return undefined;
    const o = data.overlay;
    if (!o || !Array.isArray(o.patches) || !Array.isArray(o.insertions) || !Array.isArray(o.deletions)) return undefined;
    const patches: Array<[number, string]> = [];
    for (const e of o.patches) {
      if (!Array.isArray(e) || e.length !== 2 || !isLine(e[0]) || typeof e[1] !== 'string') return undefined;
      patches.push([e[0], e[1]]);
    }
    const insertions: Array<[number, string[]]> = [];
    for (const e of o.insertions) {
      if (!Array.isArray(e) || e.length !== 2 || !isLine(e[0]) || !Array.isArray(e[1])) return undefined;
      for (const l of e[1]) if (typeof l !== 'string') return undefined;
      insertions.push([e[0], e[1] as string[]]);
    }
    const deletions: Array<[number, number]> = [];
    for (const e of o.deletions) {
      if (!Array.isArray(e) || e.length !== 2 || !isLine(e[0]) || !isLine(e[1]) || e[1] <= e[0]) return undefined;
      deletions.push([e[0], e[1]]);
    }
    const digest = typeof data.digest === 'string' && data.digest.length <= 128 ? data.digest : '';
    return { size: data.size, mtimeMs: data.mtimeMs, digest, overlay: { patches, insertions, deletions } };
  } catch {
    return undefined;
  }
}

/** true when both paths designate the same file on disk. */
async function isSameFile(a: string, b: string): Promise<boolean> {
  try {
    const [ta, tb] = await Promise.all([resolveWriteTarget(a), resolveWriteTarget(b)]);
    const pa = path.resolve(ta.path);
    const pb = path.resolve(tb.path);
    if (process.platform === 'win32' ? pa.toLowerCase() === pb.toLowerCase() : pa === pb) return true;
    if (!ta.stat || !tb.stat) return false;
    // Hard links / different spellings of one path.
    return ta.stat.ino !== 0 && ta.stat.ino === tb.stat.ino && ta.stat.dev === tb.stat.dev;
  } catch {
    return false;
  }
}

function ellipsize(s: string, max: number = 200): string {
  return s.length > max ? s.slice(0, max) + '…' : s;
}

function safeErrorMessage(e: any): string {
  // Only forward the first line of the message and cap length: full stack
  // traces or filesystem paths in errors must not leak through the webview
  // boundary (defense-in-depth: webview is sandboxed but messages may be
  // surfaced to the user verbatim).
  const raw = (e && typeof e.message === 'string') ? e.message : String(e ?? 'Unknown error');
  const firstLine = raw.split(/\r?\n/, 1)[0] ?? '';
  return firstLine.length > 500 ? firstLine.slice(0, 500) + '…' : firstLine;
}

/**
 * Message shown when writing the file failed. The usual causes get a plain
 * explanation (the raw system message — `EPERM: operation not permitted,
 * rename …` — says little to most users); anything else goes through
 * `safeErrorMessage`.
 */
function describeError(e: any): string {
  const code = e && typeof e.code === 'string' ? e.code : '';
  switch (code) {
    case 'EPERM':
    case 'EBUSY':
      return process.platform === 'win32'
        ? `The file is in use by another program or is read-only, so it could not be replaced (${code}). Close the other program and save again.`
        : `The file could not be replaced: operation not permitted (${code}).`;
    case 'EACCES':
      return 'Permission denied: the file or its folder is read-only (EACCES).';
    case 'EROFS':
      return 'The file is on a read-only file system (EROFS).';
    case 'ENOSPC':
    case 'EDQUOT':
      return `Not enough free disk space to write the file (${code}). The original file is unchanged.`;
    case 'ENOENT':
      return 'The file or its folder no longer exists (ENOENT).';
    default:
      return safeErrorMessage(e);
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

function getNonce(): string {
  // Cryptographically secure nonce for the CSP. Math.random() is not
  // suitable here: a predictable nonce would defeat the script-src policy
  // since an attacker who could inject HTML could also guess the nonce.
  return crypto.randomBytes(24).toString('base64');
}
