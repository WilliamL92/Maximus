import { formatText } from "../../protocol/format-text";
import { clampPercent, percentOf } from "../domain/format-numbers";
import { EditorContext } from "./EditorContext";
import { ProgressView } from "./ports/ProgressView";

const lingerMs = 600;

type Phase = "hidden" | "waiting" | "shown";

/** The bar under the toolbar: how far the file is indexed or saved. Its
 *  label has one decimal, so it moves at each 0.1 %, as the host's reports
 *  do. "Done" stays a moment, unless a new step starts meanwhile. */
export class FileProgress {
  // The page starts with the bar on screen, waiting for the index.
  private phase: Phase = "shown";
  private timer: number | undefined;
  private percent = 0;
  private label = "";

  constructor(
    private readonly context: EditorContext,
    private readonly view: ProgressView,
  ) {}

  /** `template` holds `{0}`, the percentage. */
  step(template: string, done: number, total: number): void {
    this.percent = clampPercent(percentOf(done, total));
    this.label = formatText(template, this.percent.toFixed(1));
    if (this.phase !== "waiting") this.paint();
  }

  /** Shows the bar only if the work still runs after `delayMs`: a quick
   *  save, as auto save makes at each pause in typing, leaves the text
   *  where it is instead of pushing it down and back. */
  startAfter(delayMs: number, template: string): void {
    if (this.phase === "hidden") {
      this.phase = "waiting";
      this.timer = this.context.scheduler.after(delayMs, () => this.paint());
    }
    this.step(template, 0, 0);
  }

  finish(): void {
    if (this.phase === "hidden") return;
    if (this.phase === "waiting") return this.hide();
    this.percent = 100;
    this.label = this.context.text.done;
    this.paint();
    this.timer = this.context.scheduler.after(lingerMs, () => this.hide());
  }

  hide(): void {
    this.cancel();
    this.phase = "hidden";
    this.view.hide();
  }

  private paint(): void {
    this.cancel();
    this.phase = "shown";
    this.view.show();
    this.view.fill(this.percent, this.label);
  }

  private cancel(): void {
    if (this.timer !== undefined) this.context.scheduler.cancel(this.timer);
    this.timer = undefined;
  }
}
