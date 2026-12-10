import de from "../../../l10n/bundle.l10n.de.json";
import es from "../../../l10n/bundle.l10n.es.json";
import fr from "../../../l10n/bundle.l10n.fr.json";
import ja from "../../../l10n/bundle.l10n.ja.json";
import zhCn from "../../../l10n/bundle.l10n.zh-cn.json";
import { HostEvent } from "../../protocol/HostEvent";
import { pageBody } from "../../protocol/page-markup";
import { translateWebviewText, WebviewText } from "../../protocol/webview-text";
import { WebviewRequest } from "../../protocol/WebviewRequest";
import { BrowserScheduler } from "../../webview/adapters/BrowserScheduler";
import { Editor } from "../../webview/application/Editor";
import { EditorState } from "../../webview/application/EditorState";
import { LineHighlighter } from "../../webview/application/LineHighlighter";
import { Page } from "../../webview/ui/Page";
import { findControlOverflows } from "./controls";
import { findOverflows } from "./overflow";

const bundles: Record<string, Record<string, string>> = { en: {}, fr, de, es, ja, "zh-cn": zhCn };

/** Every language the extension ships, the ones a layout case runs in. */
export const languages = Object.keys(bundles);

export interface Scene {
  readonly editor: Editor;
  readonly text: WebviewText;
  receive(...events: HostEvent[]): void;
  /** The last request of `type` the webview posted to the host. */
  posted<T extends WebviewRequest["type"]>(type: T): Extract<WebviewRequest, { type: T }>;
  type(fieldId: string, value: string): void;
}

/** The editor's page in `language`, as the host renders it, run by the
 *  webview's own views and controllers; the host answers only what a case
 *  hands to `receive`. */
export function showEditor(language: string): Scene {
  const bundle = bundles[language];
  const text = translateWebviewText((english) => bundle[english] ?? english);
  document.documentElement.lang = language;
  document.body.className = "";
  const markup = new DOMParser().parseFromString(`<body>${pageBody(text)}</body>`, "text/html");
  document.body.replaceChildren(...markup.body.childNodes);
  const requests: WebviewRequest[] = [];
  const state = new EditorState();
  const highlighter = new LineHighlighter(null);
  const page = new Page(state, highlighter);
  const host = { post: (request: WebviewRequest) => void requests.push(request) };
  const editor = new Editor({ host, scheduler: new BrowserScheduler(), ...page.ports() }, { state, highlighter, text, bufferLines: 20 });
  page.bind(editor);
  return {
    editor,
    text,
    receive: (...events) => events.forEach((event) => editor.receive(event)),
    posted: (type) => {
      const found = requests.filter((request) => request.type === type).pop();
      if (!found) throw new Error(`The webview posted no ${type}`);
      return found as Extract<WebviewRequest, { type: typeof type }>;
    },
    type: (fieldId, value) => {
      const field = document.getElementById(fieldId);
      if (!(field instanceof HTMLInputElement)) throw new Error(`No field #${fieldId}`);
      field.value = value;
    },
  };
}

/** What does not fit on screen now. A case whose words are not on screen
 *  fails instead of passing on whatever else shows: a bar left closed. */
export async function overflowsNow(language: string, surface: readonly string[]): Promise<string[]> {
  await atRest();
  const onScreen = flat(document.body.innerText);
  const missing = surface.filter((words) => !onScreen.includes(flat(words)));
  if (missing.length > 0) throw new Error(`Not on screen in ${language}: ${JSON.stringify(missing)}`);
  return [...findOverflows(), ...findControlOverflows()].map(
    ({ text, element, how, px }) => `${language}: "${text}" ${how} ${element} by ${px}px`,
  );
}

export async function atRest(): Promise<void> {
  for (let frame = 0; frame < 3; frame++) await new Promise((resolve) => requestAnimationFrame(resolve));
  await document.fonts.ready;
}

/** The bar that shows "Done" after the index lingers, then the view grows
 *  and the rows move up: a test measures the page after that. */
export async function progressGone(): Promise<void> {
  const bar = document.getElementById("progressBar");
  while (bar && !bar.classList.contains("hidden")) await atRest();
}

// Rendered text, as `innerText` gives it: spaces and a CSS case change aside.
const flat = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();
