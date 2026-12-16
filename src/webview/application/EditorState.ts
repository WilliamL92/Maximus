import { Caret } from "../domain/Caret";
import { Carets } from "../domain/Carets";
import { LineCache } from "../domain/LineCache";
import { RequestIds } from "../domain/RequestIds";
import { ScrollGeometry } from "../domain/ScrollGeometry";
import { SearchState } from "../domain/SearchState";
import { TabStops } from "../domain/TabStops";
import { ViewAnchors } from "../domain/ViewAnchors";
import { ViewSync } from "../domain/ViewSync";

/** What the webview knows of the open file and of its view. */
export class EditorState {
  indexReady = false;
  /** Set during a Replace All: the host rewrites the file, a local edit would be lost. */
  replaceLocked = false;
  /** The drawn window [visibleStart, visibleEnd), buffer rows included; firstVisible tops the viewport. */
  visibleStart = 0;
  visibleEnd = 0;
  firstVisible = 0;
  readonly lines = new LineCache();
  /** The primary caret; `carets` holds it and those Ctrl+D added. */
  readonly caret = new Caret();
  readonly carets = new Carets(this.caret);
  readonly search = new SearchState();
  readonly geometry = new ScrollGeometry();
  readonly tabs = new TabStops();
  readonly anchors = new ViewAnchors();
  readonly ids = new RequestIds();
  readonly sync = new ViewSync();

  /** What an answer of the host was asked for: the carets, and the text as
   *  edited so far by either side. */
  moment(): string {
    const { carets, sync } = this;
    return JSON.stringify([sync.rev, sync.editsSent, carets.all().map(({ head, anchor }) => [head, anchor])]);
  }
}
