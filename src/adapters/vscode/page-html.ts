import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { escapeHtml } from "../../protocol/escape-html";
import { pageBody } from "../../protocol/page-markup";
import { WebviewConfig } from "../../protocol/WebviewConfig";
import { WebviewText } from "../../protocol/webview-text";

const defaultBufferLines = 20;
const maxBufferLines = 10000;
const defaultTabSize = 4;
const maxTabSize = 32;

export interface PageInput {
  webview: vscode.Webview;
  mediaRoot: vscode.Uri;
  fileName: string;
  bufferLines: number;
  tabSize: number;
  /** VS Code's display language, such as `fr` or `zh-cn`. */
  language: string;
  text: WebviewText;
}

function sanitizeBufferLines(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(maxBufferLines, Math.floor(value))) : defaultBufferLines;
}

function sanitizeTabSize(value: number): number {
  return Number.isFinite(value) ? Math.max(1, Math.min(maxTabSize, Math.floor(value))) : defaultTabSize;
}

/** JSON a script element can hold: `<` escaped, so no `</script>` in the
 *  text can end the element and start markup of its own. */
function scriptJson(value: WebviewConfig): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

/** The webview page. Scripts run only with a fresh nonce from a secure
 *  source: a guessable one would let injected markup run code. */
export function renderPage({ webview, mediaRoot, fileName, bufferLines, tabSize, language, text }: PageInput): string {
  const asset = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, name));
  const nonce = randomBytes(24).toString("base64");
  const csp =
    `default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; ` +
    `script-src 'nonce-${nonce}'; font-src ${webview.cspSource};`;
  return `<!DOCTYPE html>
<html lang="${escapeHtml(language)}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <link rel="stylesheet" href="${asset("main.css")}" />
  <link rel="stylesheet" href="${asset("highlight.css")}" />
  <title>${escapeHtml(fileName)}</title>
</head>
<body>
${pageBody(text)}  <script nonce="${nonce}">window.HFV_CONFIG = ${scriptJson({ bufferLines: sanitizeBufferLines(bufferLines), tabSize: sanitizeTabSize(tabSize), text })};</script>
  <script nonce="${nonce}" src="${asset("highlight.min.js")}"></script>
  <script nonce="${nonce}" src="${asset("main.js")}"></script>
</body>
</html>`;
}
