import { ReplaceView } from "../application/ports/ReplaceView";
import { ReplaceController } from "../application/ReplaceController";
import { SearchController } from "../application/SearchController";
import { byId } from "./dom";
import { MiniBar } from "./MiniBar";

export class ReplaceBar implements ReplaceView {
  private readonly input = byId("replaceInput", HTMLInputElement);
  private readonly button = byId("replaceAllBtn", HTMLButtonElement);
  private readonly note = byId("replaceProgress", HTMLElement);
  private readonly progress = new MiniBar(byId("replaceProgressBar", HTMLElement));

  replacement(): string {
    return this.input.value;
  }

  isBusy(): boolean {
    return this.button.disabled;
  }

  setBusy(busy: boolean): void {
    this.button.disabled = busy;
  }

  setNote(text: string): void {
    this.note.textContent = text;
  }

  showProgress(percent: number, label: string): void {
    this.progress.show(percent, label);
  }

  hideProgress(): void {
    this.progress.hide();
  }

  /** Shows the banner over the editor. */
  setLocked(locked: boolean): void {
    document.body.classList.toggle("replace-locked", locked);
  }

  bind(replace: ReplaceController, search: SearchController): void {
    this.button.addEventListener("click", () => replace.run());
    this.input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        replace.run();
      } else if (event.key === "Escape") {
        search.close();
      }
    });
  }
}
