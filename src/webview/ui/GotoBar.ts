import { GotoController } from "../application/GotoController";
import { GotoView } from "../application/ports/GotoView";
import { byId } from "./dom";

export class GotoBar implements GotoView {
  private readonly bar = byId("gotoBar", HTMLElement);
  private readonly input = byId("gotoInput", HTMLInputElement);
  private readonly hint = byId("gotoHint", HTMLElement);

  open(value: string, placeholder: string): void {
    this.bar.classList.remove("hidden");
    this.input.value = value;
    this.input.placeholder = placeholder;
    this.hint.textContent = "";
    this.input.focus();
    this.input.select();
  }

  close(): void {
    this.bar.classList.add("hidden");
    this.hint.textContent = "";
  }

  isOpen(): boolean {
    return !this.bar.classList.contains("hidden");
  }

  value(): string {
    return this.input.value;
  }

  setHint(text: string): void {
    this.hint.textContent = text;
  }

  bind(goto: GotoController): void {
    this.input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        goto.apply();
      } else if (event.key === "Escape") {
        goto.close();
      }
    });
    this.input.addEventListener("input", () => goto.showHint());
    byId("closeGoto", HTMLButtonElement).addEventListener("click", () => goto.close());
  }
}
