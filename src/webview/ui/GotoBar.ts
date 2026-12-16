import { GotoController } from "../application/GotoController";
import { GotoView } from "../application/ports/GotoView";
import { bindFieldKeys, byId } from "./dom";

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

  focus(): void {
    this.input.focus();
  }

  value(): string {
    return this.input.value;
  }

  setHint(text: string): void {
    this.hint.textContent = text;
  }

  bind(goto: GotoController): void {
    bindFieldKeys(this.input, { enter: () => goto.apply(), escape: () => goto.close() });
    this.input.addEventListener("input", () => goto.showHint());
    byId("closeGoto", HTMLButtonElement).addEventListener("click", () => goto.close());
  }
}
