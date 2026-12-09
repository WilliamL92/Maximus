/** Deletes temporary files an interrupted save left next to the file. */
export interface TempSweeper {
  sweep(filePath: string): Promise<void>;
}

export interface BackupStore {
  write(destination: string, content: string): Promise<void>;
  remove(destination: string): Promise<void>;
}

/** Asks the user, in a modal dialog, before Replace All rewrites the file. */
export interface ReplaceConfirmation {
  confirm(query: string, replacement: string): Promise<boolean>;
}

/** Runs the editor's own Save, which calls back the document's save. */
export interface SaveCommand {
  run(): Promise<void>;
}

/** Hands an undoable edit to the editor's undo stack. */
export interface EditHistory {
  record(undo: () => void, redo: () => void, label: string): void;
}

export interface Settings {
  searchWorkers(): number;
}

export interface Translator {
  t(message: string, ...args: Array<string | number>): string;
}

export interface Clock {
  now(): number;
}
