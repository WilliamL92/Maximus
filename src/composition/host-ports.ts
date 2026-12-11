import * as vscode from "vscode";
import { FsBackupStore } from "../adapters/fs/FsBackupStore";
import { FsFileProbe } from "../adapters/fs/FsFileProbe";
import { FsLineReaders } from "../adapters/fs/FsLineReaders";
import { FsOverlayWriter } from "../adapters/fs/FsOverlayWriter";
import { FsTempSweeper } from "../adapters/fs/FsTempSweeper";
import {
  VscodeClipboard,
  VscodeReplaceConfirmation,
  VscodeSaveCommand,
  VscodeSettings,
  VscodeTranslator,
} from "../adapters/vscode/VscodeHostServices";
import { WorkerIndexBuilder } from "../adapters/workers/WorkerIndexBuilder";
import { WorkerReplaceEngine } from "../adapters/workers/WorkerReplaceEngine";
import { WorkerMatchFinder } from "../adapters/workers/WorkerMatchFinder";
import { WorkerPool } from "../adapters/workers/WorkerPool";
import { WorkerSearchEngine } from "../adapters/workers/WorkerSearchEngine";
import { OverlayWriter } from "../application/ports/DocumentWriters";
import { FileProbe } from "../application/ports/FileProbe";
import { BackupStore, Clipboard, Clock, ReplaceConfirmation, SaveCommand, TempSweeper, Translator } from "../application/ports/HostServices";
import { IndexBuilder } from "../application/ports/IndexBuilder";
import { LineReaderFactory } from "../application/ports/LineReader";
import { ReplaceEngine } from "../application/ports/ReplaceEngine";
import { MatchFinder } from "../application/ports/MatchFinder";
import { SearchEngine } from "../application/ports/SearchEngine";
import { cutMark } from "../protocol/clipboard";
import { webviewText } from "../protocol/webview-text";

/** Everything the use cases reach the outside world through. */
export interface HostPorts {
  readers: LineReaderFactory;
  indexBuilder: IndexBuilder;
  searchEngine: SearchEngine;
  matchFinder: MatchFinder;
  replaceEngine: ReplaceEngine;
  overlayWriter: OverlayWriter;
  probe: FileProbe;
  backups: BackupStore;
  sweeper: TempSweeper;
  confirmation: ReplaceConfirmation;
  saveCommand: SaveCommand;
  settings: VscodeSettings;
  translator: Translator;
  clock: Clock;
  clipboard: Clipboard;
  /** What the readers end a line cut at 64 KiB with. */
  cutMark: string;
}

/** The workers come from `pool`, shared by every editor. */
export function createHostPorts(pool: WorkerPool): HostPorts {
  const translator = new VscodeTranslator();
  const mark = cutMark(translator.t(webviewText.lineTruncated));
  return {
    readers: new FsLineReaders(mark),
    indexBuilder: new WorkerIndexBuilder(pool),
    searchEngine: new WorkerSearchEngine(pool),
    matchFinder: new WorkerMatchFinder(pool),
    replaceEngine: new WorkerReplaceEngine(pool),
    overlayWriter: new FsOverlayWriter(),
    probe: new FsFileProbe(),
    backups: new FsBackupStore((backupId) => vscode.Uri.parse(backupId).fsPath),
    sweeper: new FsTempSweeper(),
    confirmation: new VscodeReplaceConfirmation(),
    saveCommand: new VscodeSaveCommand(),
    settings: new VscodeSettings(),
    translator,
    clock: { now: () => Date.now() },
    clipboard: new VscodeClipboard(),
    cutMark: mark,
  };
}
