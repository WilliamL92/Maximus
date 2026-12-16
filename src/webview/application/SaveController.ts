import { formatText } from "../../protocol/format-text";
import { megabytes } from "../domain/format-numbers";
import { EditorContext } from "./EditorContext";
import { FileProgress } from "./FileProgress";
import { HostEventOf } from "./host-events";
import { StatusView } from "./ports/StatusView";
import { CaretController } from "./CaretController";
import { Renderer } from "./Renderer";
import { ViewReload } from "./ViewReload";

const barDelayMs = 300;

export interface SaveParts {
  readonly status: StatusView;
  readonly progress: FileProgress;
  readonly renderer: Renderer;
  readonly reload: ViewReload;
  readonly caret: CaretController;
}

/** Saving, and the modified mark that saving clears. */
export class SaveController {
  private readonly status: StatusView;

  constructor(
    private readonly context: EditorContext,
    private readonly parts: SaveParts,
  ) {
    this.status = parts.status;
  }

  request(): void {
    this.context.host.post({ type: "save" });
  }

  setDirty(dirty: boolean): void {
    this.status.setDirty(dirty ? this.context.text.modified : "");
  }

  onStart(): void {
    const { text } = this.context;
    this.status.showSaving(text.saving);
    this.status.setStatus(text.saving);
    this.parts.progress.startAfter(barDelayMs, text.savingPercent);
  }

  onProgress(event: HostEventOf<"saveProgress">): void {
    this.parts.progress.step(this.context.text.savingPercent, event.bytesProcessed, event.totalBytes);
  }

  onReindex(): void {
    this.status.setSavingLabel(this.context.text.reindexing);
  }

  /** The same revision: the document reads exactly as before, it is just
   *  on disk now. Another one: the file was read again from disk (it had
   *  grown), and the view reloads. */
  onSaved(event: HostEventOf<"saved">): void {
    const { state, text } = this.context;
    const { reload } = this.parts;
    this.setDirty(false);
    this.status.hideSaving();
    this.parts.progress.finish();
    const settled = state.sync.sawAll(event.seen);
    if (settled) reload.takeTotalLines(event.totalLines);
    if (Number.isInteger(event.rev) && event.rev === state.sync.rev) {
      reload.refreshAfterSave();
    } else {
      state.sync.adopt(event.rev);
      reload.dropLines();
      if (settled) this.parts.caret.clampToFile();
    }
    this.parts.renderer.render();
    this.status.setStatus(formatText(text.saved, megabytes(event.totalBytes)));
  }

  onError(event: HostEventOf<"saveError">): void {
    this.status.hideSaving();
    this.parts.progress.hide();
    this.status.setStatus(formatText(this.context.text.saveError, event.message));
  }
}
