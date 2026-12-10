export interface TempSweeper {
  /** ms until leftovers too recent to delete safely are looked at again; 0 when none. */
  sweep(filePath: string): Promise<number>;
}

/** Hot exit backups of unsaved edits. */
export interface BackupStore {
  /** Creates the destination's folder if needed. */
  write(destination: string, content: string): Promise<void>;
  remove(destination: string): Promise<void>;
  read(backupId: string): Promise<string | undefined>;
}

export interface ReplaceConfirmation {
  confirm(query: string, replacement: string): Promise<boolean>;
}

/** The editor's own Save, which calls back the document's save. */
export interface SaveCommand {
  run(): Promise<void>;
}

/** VS Code's undo stack and modified mark for one document. */
export interface EditHistory {
  record(undo: () => Promise<void>, redo: () => Promise<void>, label: string): void;
  /** Modified until the next save or revert, with no undo entry. */
  changed(): void;
  /** Settles once the editor processed everything sent so far. */
  roundTrip(): Promise<void>;
}

/** The system clipboard, for a copy too large for the webview to make. */
export interface Clipboard {
  writeText(text: string): Promise<void>;
}

export interface Settings {
  searchWorkers(): number;
  durableSave(): boolean;
}

export interface Translator {
  t(message: string, ...args: Array<string | number>): string;
}

export interface Clock {
  now(): number;
}
