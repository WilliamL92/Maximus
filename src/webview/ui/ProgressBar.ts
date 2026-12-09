import { ProgressView } from "../application/ports/ProgressView";
import { byId } from "./dom";

export class ProgressBar implements ProgressView {
  private readonly bar = byId("progressBar", HTMLElement);
  private readonly fillElement = byId("progressFill", HTMLElement);
  private readonly label = byId("progressLabel", HTMLElement);

  show(): void {
    this.bar.classList.remove("hidden");
  }

  hide(): void {
    this.bar.classList.add("hidden");
  }

  fill(percent: number, label: string): void {
    this.bar.classList.remove("indeterminate");
    this.fillElement.style.width = `${percent}%`;
    this.label.textContent = label;
  }
}
