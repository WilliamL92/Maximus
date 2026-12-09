import { WebviewText } from "../../protocol/webview-text";
import { EditorState } from "./EditorState";
import { HostPort } from "./ports/HostPort";
import { Scheduler } from "./ports/Scheduler";
import { Viewport } from "./ports/Viewport";

/** What every controller shares. */
export interface EditorContext {
  readonly state: EditorState;
  readonly host: HostPort;
  readonly scheduler: Scheduler;
  readonly viewport: Viewport;
  readonly text: WebviewText;
  /** Rows drawn beyond each edge of the viewport. */
  readonly bufferLines: number;
}
