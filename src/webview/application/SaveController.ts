import { formatText } from "../../protocol/format-text";
import { megabytes, percentOf } from "../domain/format-numbers";
import { EditorContext } from "./EditorContext";
import { HostEventOf } from "./host-events";
import { StatusView } from "./ports/StatusView";
import { Renderer } from "./Renderer";
import { ScrollController } from "./ScrollController";

/** Saving, and the modified mark that saving clears. */
export class SaveController {
  constructor(
    private readonly context: EditorContext,
    private readonly status: StatusView,
    private readonly renderer: Renderer,
    private readonly scroll: ScrollController,
  ) {}

  request(): void {
    this.context.host.post({ type: "save" });
  }

  setDirty(dirty: boolean): void {
    this.status.setDirty(dirty ? this.context.text.modified : "");
  }

  onStart(): void {
    this.status.showSaving(this.context.text.saving);
    this.status.setStatus(this.context.text.saving);
  }

  onProgress(event: HostEventOf<"saveProgress">): void {
    const percent = percentOf(event.bytesProcessed, event.totalBytes);
    this.status.setSavingLabel(formatText(this.context.text.savingPercent, percent.toFixed(1)));
  }

  onReindex(): void {
    this.status.setSavingLabel(this.context.text.reindexing);
  }

  onSaved(event: HostEventOf<"saved">): void {
    const { state, text } = this.context;
    this.setDirty(false);
    this.status.hideSaving();
    state.lines.totalLines = event.totalLines;
    this.scroll.resizeSpacer();
    state.lines.clear();
    this.renderer.render();
    this.status.setStatus(formatText(text.saved, megabytes(event.totalBytes)));
  }

  onError(event: HostEventOf<"saveError">): void {
    this.status.hideSaving();
    this.status.setStatus(formatText(this.context.text.saveError, event.message));
  }
}
