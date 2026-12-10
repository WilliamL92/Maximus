import { AbortError, AbortFlag } from "../../domain/cancel/AbortFlag";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { EditOverlay } from "../../domain/overlay/EditOverlay";
import { applyToVirtualRange } from "../../domain/overlay/virtual-lines";
import { HitStore } from "../../domain/search/HitStore";
import { ReplaceQuery, SearchQuery } from "../../protocol/WebviewRequest";
import { OverlayWriter, SaveOptions, SaveOutcome } from "../ports/DocumentWriters";
import { FileIdentity, FileProbe, FileStat } from "../ports/FileProbe";
import { IndexBuilder, IndexProgress } from "../ports/IndexBuilder";
import { ReplaceEngine, ReplaceHooks, ReplaceOutcome } from "../ports/ReplaceEngine";
import { SearchEngine, SearchListener } from "../ports/SearchEngine";
import { MemoryFile } from "./fakes";

export function storeOf(lines: number[], truncated = false): HitStore {
  const store = new HitStore();
  const count = lines.length;
  store.appendBatch(0, { lines: Uint32Array.from(lines), cols: new Uint32Array(count), lens: new Uint16Array(count).fill(2), count });
  store.seal();
  store.truncated = truncated;
  return store;
}

/** The file's digest is its text: another text is another file. */
export class FakeProbe implements FileProbe {
  /** What `stillDescribes` answers. */
  same = true;

  constructor(private readonly file: MemoryFile) {}

  async stat(): Promise<FileStat> {
    return { size: this.file.size, mtimeMs: this.file.mtimeMs };
  }

  async identify(_filePath: string, extent: number): Promise<FileIdentity | undefined> {
    return { size: this.file.size, mtimeMs: this.file.mtimeMs, extent, digest: this.file.lines.join("\n") };
  }

  async stillDescribes(): Promise<boolean> {
    return this.same;
  }

  async isSameFile(first: string, second: string): Promise<boolean> {
    return first === second;
  }
}

export class FakeIndexBuilder implements IndexBuilder {
  builds = 0;
  failure?: Error;

  constructor(private readonly file: MemoryFile) {}

  async build(_path: string, index: SparseLineIndex, options: { abort?: AbortFlag }, onProgress?: (progress: IndexProgress) => void): Promise<void> {
    this.builds++;
    if (this.failure) throw this.failure;
    if (options.abort?.aborted) throw new AbortError();
    const totalBytes = this.file.size;
    onProgress?.({ bytesRead: 0, totalBytes, linesIndexed: 0 });
    onProgress?.({ bytesRead: totalBytes, totalBytes, linesIndexed: this.file.lines.length });
    this.file.indexInto(index);
  }
}

/** Writes the document as shown; the index is rebuilt unless `outcome` says otherwise. */
export class FakeWriter implements OverlayWriter {
  readonly saves: SaveOptions[] = [];
  readonly copies = new Map<string, string[]>();
  failure?: Error;
  /** Thrown once the file was released for the rename. */
  commitFailure?: Error;
  outcome?: Partial<SaveOutcome>;

  constructor(private readonly file: MemoryFile) {}

  async save(_path: string, overlay: EditOverlay, index: SparseLineIndex, options: SaveOptions): Promise<SaveOutcome> {
    this.saves.push(options);
    const originalTotal = index.totalLines;
    const end = overlay.virtualLineCount(originalTotal);
    const read = async (start: number, count: number) => this.file.lines.slice(start, start + count);
    const lines = await applyToVirtualRange(overlay, { start: 0, end, originalTotal }, read);
    options.onProgress?.(0, index.totalBytes);
    options.onProgress?.(index.totalBytes, index.totalBytes);
    if (this.failure) throw this.failure;
    const done = { inPlace: false, shifts: null, newSize: this.file.size, endsWithNewline: true };
    if (options.destination) {
      this.copies.set(options.destination, lines);
      return done;
    }
    await options.beforeCommit?.();
    if (this.commitFailure) throw this.commitFailure;
    this.file.lines = lines;
    this.file.mtimeMs++;
    return { ...done, newSize: this.file.size, ...this.outcome };
  }
}

/** Replaces text across the whole file, line feeds included. */
export class FakeReplaceEngine implements ReplaceEngine {
  readonly hooks: ReplaceHooks[] = [];
  failure?: Error;
  commitFailure?: Error;

  constructor(private readonly file: MemoryFile) {}

  async replaceAll(target: { index: SparseLineIndex }, query: ReplaceQuery, hooks: ReplaceHooks): Promise<ReplaceOutcome> {
    this.hooks.push(hooks);
    const pieces = this.file.lines.join("\n").split(query.query);
    const replacements = pieces.length - 1;
    hooks.onProgress?.(0, this.file.size, 0);
    hooks.onProgress?.(this.file.size, this.file.size, replacements);
    if (this.failure) throw this.failure;
    if (replacements === 0) return { replacements, changed: false };
    await hooks.beforeCommit?.();
    if (this.commitFailure) throw this.commitFailure;
    this.file.lines = pieces.join(query.replacement).split("\n");
    this.file.mtimeMs++;
    this.file.indexInto(target.index);
    return { replacements, changed: true };
  }
}

/** Finds the lines holding the query, unless `run` decides. */
export class FakeSearchEngine implements SearchEngine {
  readonly queries: Array<SearchQuery & { workers: number }> = [];
  run?: (listener: SearchListener, abort: AbortFlag) => Promise<HitStore>;

  constructor(private readonly file: MemoryFile) {}

  async search(_file: unknown, query: SearchQuery & { workers: number }, listener: SearchListener, abort: AbortFlag): Promise<HitStore> {
    this.queries.push(query);
    if (this.run) return this.run(listener, abort);
    return storeOf(this.file.lines.flatMap((line, i) => (line.includes(query.query) ? [i] : [])));
  }
}
