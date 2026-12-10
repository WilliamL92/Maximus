import * as vscode from "vscode";
import { FsBackupStore } from "../adapters/fs/FsBackupStore";
import { FsFileProbe } from "../adapters/fs/FsFileProbe";
import { FsLineReaders } from "../adapters/fs/FsLineReaders";
import { FsOverlayWriter } from "../adapters/fs/FsOverlayWriter";
import { FsTempSweeper } from "../adapters/fs/FsTempSweeper";
import {
  VscodeReplaceConfirmation,
  VscodeSaveCommand,
  VscodeSettings,
  VscodeTranslator,
} from "../adapters/vscode/VscodeHostServices";
import { WorkerIndexBuilder } from "../adapters/workers/WorkerIndexBuilder";
import { WorkerReplaceEngine } from "../adapters/workers/WorkerReplaceEngine";
import { WorkerMatchFinder } from "../adapters/workers/WorkerMatchFinder";
import { WorkerSearchEngine } from "../adapters/workers/WorkerSearchEngine";
import { OverlayWriter } from "../application/ports/DocumentWriters";
import { FileProbe } from "../application/ports/FileProbe";
import { BackupStore, Clock, ReplaceConfirmation, SaveCommand, TempSweeper, Translator } from "../application/ports/HostServices";
import { IndexBuilder } from "../application/ports/IndexBuilder";
import { LineReaderFactory } from "../application/ports/LineReader";
import { ReplaceEngine } from "../application/ports/ReplaceEngine";
import { MatchFinder } from "../application/ports/MatchFinder";
import { SearchEngine } from "../application/ports/SearchEngine";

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
}

export function createHostPorts(): HostPorts {
  const translator = new VscodeTranslator();
  return {
    readers: new FsLineReaders(` ${translator.t("…[line truncated]")}`),
    indexBuilder: new WorkerIndexBuilder(),
    searchEngine: new WorkerSearchEngine(),
    matchFinder: new WorkerMatchFinder(),
    replaceEngine: new WorkerReplaceEngine(),
    overlayWriter: new FsOverlayWriter(),
    probe: new FsFileProbe(),
    backups: new FsBackupStore((backupId) => vscode.Uri.parse(backupId).fsPath),
    sweeper: new FsTempSweeper(),
    confirmation: new VscodeReplaceConfirmation(),
    saveCommand: new VscodeSaveCommand(),
    settings: new VscodeSettings(),
    translator,
    clock: { now: () => Date.now() },
  };
}
