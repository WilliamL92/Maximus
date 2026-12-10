import { LiteralRule } from "../../protocol/literal-match";
import { maxQueryLength } from "../../protocol/WebviewRequest";
import { nextMatch } from "../domain/next-match";
import { TextPosition } from "../domain/TextPosition";
import { wordAround } from "../domain/word-bounds";
import { EditorContext } from "./EditorContext";
import { EditorState } from "./EditorState";
import { HostEventOf } from "./host-events";
import { SearchView } from "./ports/SearchView";
import { Renderer } from "./Renderer";
import { ScrollController } from "./ScrollController";

export interface NextMatchParts {
  readonly view: SearchView;
  readonly scroll: ScrollController;
  readonly renderer: Renderer;
}

/** What an answer of the host was asked for: the carets, and the text as
 *  edited so far by either side. */
function keyOf({ carets, sync }: EditorState): string {
  return JSON.stringify([sync.rev, sync.editsSent, carets.all().map(({ head, anchor }) => [head, anchor])]);
}

/** Ctrl+D, as in VS Code: a caret selecting nothing takes its word; a
 *  selection adds the next match of the first selection's text after the
 *  one added last, past the end of the file and back from its start,
 *  until every match is selected. The cached lines are searched first,
 *  then the host searches the file from the first line that is not cached. */
export class NextMatchController {
  /** The host's answer awaited, and the carets it is for. */
  private awaited = 0;
  private askedFor = "";

  constructor(
    private readonly context: EditorContext,
    private readonly parts: NextMatchParts,
  ) {}

  /** True when the key was used. */
  addNext(): boolean {
    const { state } = this.context;
    const head = state.caret.head;
    if (!state.indexReady || state.replaceLocked || !head) return false;
    // A range edit waits for its answer: the view is not up to date yet.
    if (state.sync.rangeReplyWanted) return true;
    if (this.awaited !== 0) {
      // Pressed again while the host searches: the answer brings the match.
      if (keyOf(state) === this.askedFor) return true;
      this.cancel();
    }
    const last = state.carets.last().range();
    if (!last) return this.selectWords();
    // The first selection gives the text: a match found in another case
    // does not change what is looked for.
    const first = state.carets.primary.range();
    const source = first ?? last;
    const needle = state.lines.get(source.fromLine)?.slice(source.fromCol, source.toCol);
    // A match never spans lines: a selection over several has none.
    if (needle === undefined || source.toLine !== source.fromLine || needle.length > maxQueryLength) return true;
    // The first caret ends the round: every match from there on is selected.
    const until = first ? { line: first.fromLine, col: first.fromCol } : head;
    this.find(this.ruleFor(needle), { line: last.toLine, col: last.toCol }, until);
    return true;
  }

  onAnswer(event: HostEventOf<"nextMatch">): void {
    if (event.requestId !== this.awaited) return;
    this.awaited = 0;
    const { match } = event;
    if (match && keyOf(this.context.state) === this.askedFor) this.add(match.line, match.col, match.length);
  }

  /** Stops the host's search, whose answer no longer applies. */
  cancel(): void {
    if (this.awaited === 0) return;
    this.awaited = 0;
    this.context.host.post({ type: "cancelFindNext" });
  }

  private find(rule: LiteralRule, from: TextPosition, until: TextPosition): void {
    const { state, host } = this.context;
    const found = nextMatch(state.lines, rule, from, until);
    if (found.kind === "found") this.add(found.line, found.col, rule.needle.length);
    if (found.kind !== "ask") return;
    this.awaited = state.ids.next();
    this.askedFor = keyOf(state);
    const { needle, caseSensitive, wholeWord } = rule;
    const { line: fromLine, col: fromCol } = found.from;
    host.post({ type: "findNext", requestId: this.awaited, query: needle, caseSensitive, wholeWord, fromLine, fromCol, untilLine: until.line, untilCol: until.col });
  }

  /** After a word taken at a lone caret, whole words with their case, as
   *  VS Code does; otherwise the search bar's toggles. */
  private ruleFor(needle: string): LiteralRule {
    if (this.context.state.carets.wordSearch) return { needle, caseSensitive: true, wholeWord: true };
    const { caseSensitive, wholeWord } = this.parts.view.query();
    return { needle, caseSensitive, wholeWord };
  }

  private selectWords(): boolean {
    const { carets, lines } = this.context.state;
    for (const caret of carets.all()) {
      const text = caret.head && !caret.range() ? lines.get(caret.head.line) : undefined;
      if (!caret.head || text === undefined) continue;
      const { start, end } = wordAround(text, caret.head.col);
      if (start === end) continue;
      caret.anchor = { line: caret.head.line, col: start };
      caret.moveHead({ line: caret.head.line, col: end }, true, false);
      carets.wordSearch = !carets.multiple;
    }
    this.parts.renderer.schedule();
    return true;
  }

  private add(line: number, col: number, length: number): void {
    const { state, viewport, bufferLines } = this.context;
    state.carets.add({ fromLine: line, fromCol: col, toLine: line, toCol: col + length });
    // Centered when out of view, as VS Code reveals the match.
    const first = state.visibleStart + bufferLines;
    const count = Math.max(1, Math.floor(viewport.clientHeight() / state.geometry.lineHeight));
    if (line < first || line >= first + count) this.parts.scroll.jumpToLine(line);
    this.parts.renderer.schedule();
  }
}
