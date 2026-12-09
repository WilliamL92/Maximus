/** The toolbar: status text, modified mark and save indicator. */
export interface StatusView {
  setStatus(text: string): void;
  setDirty(text: string): void;
  /** Shows the save indicator and disables the save button. */
  showSaving(label: string): void;
  setSavingLabel(label: string): void;
  hideSaving(): void;
}
