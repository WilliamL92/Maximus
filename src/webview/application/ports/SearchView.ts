import { SearchQuery } from "../../../protocol/WebviewRequest";

export interface SearchView {
  open(withReplace: boolean): void;
  close(): void;
  isOpen(): boolean;
  query(): SearchQuery;
  setCount(text: string): void;
  clearCountTitle(): void;
  showProgress(percent: number, label: string): void;
  hideProgress(): void;
}
