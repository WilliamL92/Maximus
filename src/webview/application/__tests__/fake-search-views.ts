import { SearchQuery } from "../../../protocol/WebviewRequest";
import { ReplaceView } from "../ports/ReplaceView";
import { SearchView } from "../ports/SearchView";
import { Shown } from "./fake-views";

export class FakeSearchView implements SearchView {
  opened = false;
  withReplace = false;
  input: SearchQuery = { query: "", isRegex: false, caseSensitive: false, wholeWord: false };
  count = "";
  title = "tip";
  progress: Shown | null = null;

  open(withReplace: boolean): void {
    this.opened = true;
    this.withReplace = this.withReplace || withReplace;
  }

  close(): void {
    this.opened = false;
    this.withReplace = false;
  }

  isOpen(): boolean {
    return this.opened;
  }

  query(): SearchQuery {
    return { ...this.input };
  }

  setCount(text: string): void {
    this.count = text;
  }

  setCountTitle(title: string): void {
    this.title = title;
  }

  showProgress(percent: number, label: string): void {
    this.progress = { percent, label };
  }

  hideProgress(): void {
    this.progress = null;
  }
}

export class FakeReplaceView implements ReplaceView {
  value = "omega";
  busy = false;
  note = "";
  locked = false;
  progress: Shown | null = null;

  replacement(): string {
    return this.value;
  }

  isBusy(): boolean {
    return this.busy;
  }

  setBusy(busy: boolean): void {
    this.busy = busy;
  }

  setNote(text: string): void {
    this.note = text;
  }

  showProgress(percent: number, label: string): void {
    this.progress = { percent, label };
  }

  hideProgress(): void {
    this.progress = null;
  }

  setLocked(locked: boolean): void {
    this.locked = locked;
  }
}
