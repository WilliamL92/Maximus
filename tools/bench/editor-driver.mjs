// Loads a built extension host (`out/extension.js`) against the stand-in
// `vscode` module and drives one editor the way its webview would.
import Module, { createRequire } from "node:module";
import path from "node:path";
import { createStandInVscode } from "./stand-in-vscode.mjs";

const token = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose: () => undefined }) };

function loadExtension(outDir, settings) {
  const { api, state } = createStandInVscode(settings);
  const load = Module._load;
  Module._load = function (request, ...rest) {
    return request === "vscode" ? api : load.call(this, request, ...rest);
  };
  const extension = createRequire(import.meta.url)(path.resolve(outDir, "extension.js"));
  const root = path.resolve(outDir, "..");
  extension.activate({ subscriptions: [], extensionUri: api.Uri.file(root), extensionPath: root });
  return { api, state };
}

function recordingPanel(posted, notify) {
  let receive = () => undefined;
  const webview = {
    options: {},
    html: "",
    cspSource: "vscode-resource:",
    asWebviewUri: (uri) => uri,
    postMessage: async (message) => {
      posted.push(message);
      notify();
      return true;
    },
    onDidReceiveMessage: (listener) => {
      receive = listener;
      return { dispose: () => undefined };
    },
  };
  const panel = { webview, active: false, onDidDispose: () => ({ dispose: () => undefined }), onDidChangeViewState: () => ({ dispose: () => undefined }) };
  return { panel, send: (message) => receive(message) };
}

/** Opens `filePath` and waits for `ready`. `request(message, until)` posts a
 *  message and resolves with what the host posted until `until` matched. */
export async function openEditor(outDir, filePath, settings = {}) {
  const { api, state } = loadExtension(outDir, settings);
  const provider = state.providers.get("maximus.editor");
  const posted = [];
  let waiters = [];
  const notify = () => {
    const pending = waiters;
    waiters = [];
    pending.forEach((check) => check());
  };
  const { panel, send } = recordingPanel(posted, notify);
  const until = (from, done) =>
    new Promise((resolve) => {
      const check = () => {
        const index = posted.findIndex((message, i) => i >= from && done(message));
        if (index >= 0) resolve(posted.slice(from, index + 1));
        else waiters.push(check);
      };
      check();
    });
  const request = (message, done) => {
    const from = posted.length;
    send(message);
    return until(from, (event) => done(event) || event.type === "error");
  };
  const document = await provider.openCustomDocument(api.Uri.file(filePath), {}, token);
  await provider.resolveCustomEditor(document, panel, token);
  state.saveHandler = () => provider.saveCustomDocument(document, token);
  const opened = await request({ type: "webviewReady" }, (event) => event.type === "ready");
  // Edits carry the revision the host announced last: it refuses others.
  const revision = () => posted.findLast((event) => Number.isInteger(event.rev))?.rev ?? 0;
  return { opened, request, revision, save: () => provider.saveCustomDocument(document, token), state };
}
