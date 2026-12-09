import { StatusView } from "../application/ports/StatusView";
import { byId } from "./dom";

export class StatusBar implements StatusView {
  private readonly status = byId("status", HTMLElement);
  private readonly dirty = byId("dirty", HTMLElement);
  private readonly indicator = byId("saveIndicator", HTMLElement);
  private readonly label = byId("saveLabel", HTMLElement);
  readonly saveButton = byId("saveBtn", HTMLButtonElement);

  setStatus(text: string): void {
    this.status.textContent = text;
  }

  setDirty(text: string): void {
    this.dirty.textContent = text;
  }

  showSaving(label: string): void {
    this.indicator.classList.remove("hidden");
    this.label.textContent = label;
    this.saveButton.disabled = true;
  }

  setSavingLabel(label: string): void {
    this.label.textContent = label;
  }

  hideSaving(): void {
    this.indicator.classList.add("hidden");
    this.saveButton.disabled = false;
  }
}
