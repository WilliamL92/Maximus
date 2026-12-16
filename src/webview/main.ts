import "./ui/styles/index.css";
import { configGlobal, WebviewConfig } from "../protocol/WebviewConfig";
import { webviewText } from "../protocol/webview-text";
import { BrowserScheduler } from "./adapters/BrowserScheduler";
import { HljsHighlighter } from "./adapters/HljsHighlighter";
import { VsCodeHost } from "./adapters/VsCodeHost";
import { Editor } from "./application/Editor";
import { EditorState } from "./application/EditorState";
import { LineHighlighter } from "./application/LineHighlighter";
import { Page } from "./ui/Page";

declare global {
  interface Window {
    [configGlobal]?: WebviewConfig;
  }
}

const host = new VsCodeHost();
const config = window[configGlobal] ?? { bufferLines: 20, tabSize: 4 };
const state = new EditorState();
state.tabs.size = config.tabSize;
document.documentElement.style.setProperty("--tab-size", String(config.tabSize));
const highlighter = new LineHighlighter(HljsHighlighter.fromPage());
const page = new Page(state, highlighter);
const editor = new Editor(
  { host, scheduler: new BrowserScheduler(), ...page.ports() },
  { state, highlighter, text: { ...webviewText, ...config.text }, bufferLines: config.bufferLines },
);
page.bind(editor);
host.listen((event) => editor.receive(event));
host.post({ type: "webviewReady" });
