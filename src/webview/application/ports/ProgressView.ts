/** The progress bar under the toolbar: indexing and saving. */
export interface ProgressView {
  show(): void;
  hide(): void;
  fill(percent: number, label: string): void;
}
