import { within } from "./dom";

/** The thin progress bar under the search or the replace row. */
export class MiniBar {
  private readonly fill: HTMLElement;
  private readonly label: HTMLElement;

  constructor(private readonly bar: HTMLElement) {
    this.fill = within(bar, ".mxs-mini-fill", HTMLElement);
    this.label = within(bar, ".mxs-mini-label", HTMLElement);
  }

  show(percent: number, label: string): void {
    this.bar.classList.remove("hidden");
    this.fill.style.width = `${percent}%`;
    this.label.textContent = label;
  }

  hide(): void {
    this.bar.classList.add("hidden");
    this.fill.style.width = "0%";
  }
}
