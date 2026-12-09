import { FsBackupStore } from "../adapters/fs/FsBackupStore";
import { FsLineReaders } from "../adapters/fs/FsLineReaders";
import { FsOverlayWriter } from "../adapters/fs/FsOverlayWriter";
import { FsTempSweeper } from "../adapters/fs/FsTempSweeper";
import { StreamCopyWriter } from "../adapters/fs/StreamCopyWriter";
import { StreamReplaceWriter } from "../adapters/fs/StreamReplaceWriter";
import {
  VscodeReplaceConfirmation,
  VscodeSaveCommand,
  VscodeSettings,
  VscodeTranslator,
} from "../adapters/vscode/VscodeHostServices";
import { WorkerIndexBuilder } from "../adapters/workers/WorkerIndexBuilder";
import { WorkerSearchEngine } from "../adapters/workers/WorkerSearchEngine";
import { BackupStore, Clock, ReplaceConfirmation, SaveCommand, TempSweeper, Translator } from "../application/ports/HostServices";
import { CopyWriter, OverlayWriter, ReplaceWriter } from "../application/ports/DocumentWriters";
import { IndexBuilder } from "../application/ports/IndexBuilder";
import { LineReaderFactory } from "../application/ports/LineReader";
import { SearchEngine } from "../application/ports/SearchEngine";

/** Everything the use cases reach the outside world through. */
export interface HostPorts {
  readers: LineReaderFactory;
  indexBuilder: IndexBuilder;
  searchEngine: SearchEngine;
  overlayWriter: OverlayWriter;
  replaceWriter: ReplaceWriter;
  copier: CopyWriter;
  backups: BackupStore;
  sweeper: TempSweeper;
  confirmation: ReplaceConfirmation;
  saveCommand: SaveCommand;
  settings: VscodeSettings;
  translator: Translator;
  clock: Clock;
}

export function createHostPorts(): HostPorts {
  const translator = new VscodeTranslator();
  return {
    readers: new FsLineReaders(` ${translator.t("…[line truncated]")}`),
    indexBuilder: new WorkerIndexBuilder(),
    searchEngine: new WorkerSearchEngine(),
    overlayWriter: new FsOverlayWriter(),
    replaceWriter: new StreamReplaceWriter(),
    copier: new StreamCopyWriter(),
    backups: new FsBackupStore(),
    sweeper: new FsTempSweeper(),
    confirmation: new VscodeReplaceConfirmation(),
    saveCommand: new VscodeSaveCommand(),
    settings: new VscodeSettings(),
    translator,
    clock: { now: () => Date.now() },
  };
}
