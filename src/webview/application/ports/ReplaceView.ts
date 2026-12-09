export interface ReplaceView {
  replacement(): string;
  /** True while a Replace All waits for its confirmation or runs. */
  isBusy(): boolean;
  setBusy(busy: boolean): void;
  setNote(text: string): void;
  showProgress(percent: number, label: string): void;
  hideProgress(): void;
  setLocked(locked: boolean): void;
}
