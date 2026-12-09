/** The indexing progress bar under the toolbar. */
export interface ProgressView {
  show(): void;
  hide(): void;
  fill(percent: number, label: string): void;
}
