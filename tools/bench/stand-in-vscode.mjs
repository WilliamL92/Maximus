// The part of the `vscode` module Maximus uses, for running a built
// extension host in plain Node: it registers its editor, reads settings,
// asks questions and translates like VS Code in English.
import path from "node:path";

class Uri {
  constructor(fsPath) {
    this.fsPath = fsPath;
    this.scheme = "file";
    this.path = fsPath.replace(/\\/g, "/");
  }
  static file(filePath) {
    return new Uri(path.resolve(filePath));
  }
  static joinPath(base, ...segments) {
    return new Uri(path.join(base.fsPath, ...segments));
  }
  toString() {
    return `file://${this.path}`;
  }
}

class EventEmitter {
  listeners = [];
  event = (listener) => {
    this.listeners.push(listener);
    return { dispose: () => undefined };
  };
  fire(value) {
    for (const listener of this.listeners) listener(value);
  }
}

const disposable = { dispose: () => undefined };

class TabInputCustom {
  constructor(uri, viewType) {
    this.uri = uri;
    this.viewType = viewType;
  }
}

function format(message, args) {
  if (args.length === 0) return message;
  return message.replace(/\{(\d+)\}/g, (match, index) => (args[index] === undefined ? match : String(args[index])));
}

/** `state.answer` is what the next question gets; `state.saveHandler` runs
 *  when the extension asks for the editor's Save. */
export function createStandInVscode(settings = {}) {
  const state = { providers: new Map(), answer: undefined, saveHandler: undefined, settings };
  const api = {
    Uri,
    EventEmitter,
    TabInputCustom,
    env: { language: "en" },
    l10n: { t: (message, ...args) => format(message, args) },
    window: {
      activeTextEditor: undefined,
      registerCustomEditorProvider(viewType, provider) {
        state.providers.set(viewType, provider);
        return disposable;
      },
      showWarningMessage: async () => state.answer,
      tabGroups: { activeTabGroup: { activeTab: undefined }, onDidChangeTabs: () => disposable },
    },
    commands: {
      registerCommand: () => disposable,
      executeCommand: async (command) => (command === "workbench.action.files.save" ? state.saveHandler?.() : undefined),
    },
    workspace: {
      getConfiguration: () => ({ get: (key, fallback) => (key in state.settings ? state.settings[key] : fallback) }),
    },
  };
  return { api, state };
}
