import { webviewText } from "../../../protocol/webview-text";
import { Editor } from "../Editor";
import { EditorState } from "../EditorState";
import { LineHighlighter } from "../LineHighlighter";
import { SyntaxHighlighter } from "../ports/SyntaxHighlighter";
import { FakeHost, FakeLinesView, FakeViewport } from "./fake-ports";
import { FakeReplaceView, FakeSearchView } from "./fake-search-views";
import { FakeGotoView, FakeProgress, FakeStatus } from "./fake-views";
import { FakeScheduler } from "./FakeScheduler";

const bufferLines = 2;

/** An editor wired to fakes: 180 px of viewport, 18 px rows, so 10 rows. */
export function editorHarness(syntax: SyntaxHighlighter | null = null) {
  const ports = {
    host: new FakeHost(),
    scheduler: new FakeScheduler(),
    viewport: new FakeViewport(),
    lines: new FakeLinesView(),
    status: new FakeStatus(),
    progress: new FakeProgress(),
    search: new FakeSearchView(),
    replace: new FakeReplaceView(),
    goto: new FakeGotoView(),
  };
  const state = new EditorState();
  const highlighter = new LineHighlighter(syntax);
  const editor = new Editor(ports, { state, highlighter, text: webviewText, bufferLines });
  return { ...ports, state, highlighter, editor };
}

export type Harness = ReturnType<typeof editorHarness>;

/** Answers the last lines request with `lines` from `start`, as the host does. */
export function answerLines(harness: Harness, lines: readonly string[], start = 0): void {
  const requests = harness.host.ofType("requestLines");
  const request = requests[requests.length - 1];
  if (!request) throw new Error("no line request to answer");
  const totalLines = harness.state.lines.totalLines;
  harness.editor.receive({ type: "lines", requestId: request.requestId, start, lines: [...lines], totalLines });
}

/** A ready file of `totalLines`, its first lines cached, the indexing bar
 *  gone; nothing posted yet. */
export function readyHarness(totalLines: number, cached: readonly string[] = []): Harness {
  const harness = editorHarness();
  harness.editor.receive({ type: "ready", totalLines, totalBytes: 3 * 1024 * 1024, fileName: "f.txt", language: "plaintext", rev: 0, seen: 0 });
  if (cached.length > 0) answerLines(harness, cached);
  harness.scheduler.flushFrames();
  harness.scheduler.advance(600);
  harness.host.clear();
  return harness;
}

/** `count` lines named "line 0", "line 1"… */
export function numberedLines(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `line ${i}`);
}
