import { CopyOutcome, cutMark, maxClipboardLength } from "../../protocol/clipboard";
import { formatText } from "../../protocol/format-text";
import { CopyMeta, normalizeBreaks } from "../domain/clipboard-data";
import { CopySpans, planCopy } from "../domain/copy-plan";
import { pastedLength, planPaste } from "../domain/paste-plan";
import { CaretController } from "./CaretController";
import { EditController } from "./EditController";
import { EditorContext } from "./EditorContext";
import { HostEventOf } from "./host-events";
import { MultiCaretEdit } from "./MultiCaretEdit";
import { StatusView } from "./ports/StatusView";

export interface ClipboardParts {
  readonly edit: EditController;
  readonly multi: MultiCaretEdit;
  readonly caret: CaretController;
  readonly status: StatusView;
}

/** What a copy puts on the clipboard: the text, and how it was copied. */
export interface CopiedText {
  readonly text: string;
  readonly meta: CopyMeta;
}

type Refusal = Exclude<CopyOutcome, "copied"> | "pasteTooLarge";

interface Asked {
  readonly requestId: number;
  readonly cut: boolean;
  readonly moment: string;
}

/** Copy, cut and paste at the carets, as in VS Code. The page hands over
 *  the clipboard events; a copy of lines the cache lacks is made by the
 *  host, which writes the clipboard itself, and a cut then deletes. */
export class ClipboardController {
  /** The last copy made here: a paste of the same text knows how it was copied. */
  private last: CopiedText | null = null;
  private asked: Asked | null = null;

  constructor(
    private readonly context: EditorContext,
    private readonly parts: ClipboardParts,
  ) {}

  /** The text to put on the clipboard now; null when there is none, or
   *  when the host writes it. A cut deletes what it copied. */
  copy(cut: boolean): CopiedText | null {
    const { state, text } = this.context;
    if (!state.indexReady || !state.caret.head) return null;
    const plan = planCopy(state.carets.all().map((caret) => caret.span()), state.lines, cutMark(text.lineTruncated));
    if (plan.kind === "refused") return this.refuse(plan.why);
    // The host writes the clipboard in the order asked: a copy it still
    // makes would land over this one, made here.
    if (plan.kind === "host" || this.asked) return this.ask(plan, cut);
    this.last = { text: plan.text, meta: plan.meta };
    if (cut && this.editable()) this.remove();
    return this.last;
  }

  /** `meta` is what an editor wrote next to the text, if any. */
  paste(raw: string, meta: CopyMeta | null): void {
    const { state } = this.context;
    if (!this.editable() || raw === "") return;
    const text = normalizeBreaks(raw);
    const known = meta ?? (this.last?.text === text ? this.last.meta : null);
    const carets = state.carets.all();
    const plan = planPaste(text, carets.map((caret) => caret.span()), known);
    if (pastedLength(plan, carets.length) > maxClipboardLength) return void this.refuse("pasteTooLarge");
    const { edit, multi } = this.parts;
    if (plan.kind === "lines") multi.type({ insertAbove: plan.text });
    else if (plan.kind === "each") multi.type({ insertEach: plan.texts });
    else if (state.carets.multiple) multi.type({ insert: plan.text });
    else edit.insert(plan.text);
    this.reveal();
  }

  onCopied(event: HostEventOf<"copied">): void {
    const asked = this.asked;
    if (asked?.requestId !== event.requestId) return;
    this.asked = null;
    if (event.outcome !== "copied") return void this.refuse(event.outcome);
    // A cut deletes only what it copied: not once a caret or the text moved.
    if (asked.cut && asked.moment === this.context.state.moment() && this.editable()) this.remove();
  }

  /** As typing: not during a Replace All, nor while an edit awaits its answer. */
  private editable(): boolean {
    const { state } = this.context;
    return state.indexReady && !state.replaceLocked && state.caret.head !== null && !state.sync.rangeReplyWanted;
  }

  /** Each selection, or the line of a caret that selects nothing. */
  private remove(): void {
    const { state } = this.context;
    if (state.carets.multiple || !state.caret.range()) this.parts.multi.type({ cut: true });
    else this.parts.edit.remove("forward");
    this.reveal();
  }

  private ask(plan: CopySpans, cut: boolean): null {
    const { state, host } = this.context;
    const requestId = state.ids.next();
    this.asked = { requestId, cut, moment: state.moment() };
    this.last = null;
    host.post({ type: "copy", requestId, rev: state.sync.rev, spans: plan.spans, wholeLines: plan.wholeLines });
    return null;
  }

  private refuse(why: Refusal): null {
    const { text } = this.context;
    const limit = String(maxClipboardLength / 1024 / 1024);
    const messages: Record<Refusal, string> = {
      tooLarge: formatText(text.copyTooLarge, limit),
      pasteTooLarge: formatText(text.pasteTooLarge, limit),
      cutLine: text.copyCutLine,
      stale: text.copyStale,
    };
    this.parts.status.setStatus(formatText(text.error, messages[why]));
    return null;
  }

  /** A lone caret stays in view, as after a key. */
  private reveal(): void {
    const { state } = this.context;
    const head = state.caret.head;
    if (!state.carets.multiple && head) this.parts.caret.placeAndReveal(head);
  }
}
