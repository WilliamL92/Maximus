import { GotoView } from "../ports/GotoView";
import { ProgressView } from "../ports/ProgressView";
import { StatusView } from "../ports/StatusView";

export interface Shown {
  percent: number;
  label: string;
}

export class FakeStatus implements StatusView {
  status = "";
  dirty = "";
  saving: string | null = null;

  setStatus(text: string): void {
    this.status = text;
  }

  setDirty(text: string): void {
    this.dirty = text;
  }

  showSaving(label: string): void {
    this.saving = label;
  }

  setSavingLabel(label: string): void {
    this.saving = label;
  }

  hideSaving(): void {
    this.saving = null;
  }
}

export class FakeProgress implements ProgressView {
  visible = false;
  shown: Shown | null = null;

  show(): void {
    this.visible = true;
  }

  hide(): void {
    this.visible = false;
  }

  fill(percent: number, label: string): void {
    this.shown = { percent, label };
  }
}

export class FakeGotoView implements GotoView {
  opened = false;
  focused = 0;
  input = "";
  placeholder = "";
  hint = "";

  open(value: string, placeholder: string): void {
    this.opened = true;
    this.input = value;
    this.placeholder = placeholder;
  }

  close(): void {
    this.opened = false;
  }

  isOpen(): boolean {
    return this.opened;
  }

  focus(): void {
    this.focused++;
  }

  value(): string {
    return this.input;
  }

  setHint(text: string): void {
    this.hint = text;
  }
}
