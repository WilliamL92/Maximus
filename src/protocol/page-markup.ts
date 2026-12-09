import { escapeHtml } from "./escape-html";
import { formatText } from "./format-text";
import { WebviewText } from "./webview-text";

/** Text for the page source, where non-breaking spaces stay visible. */
function html(text: string): string {
  return escapeHtml(text).replace(/\u00a0/g, "&nbsp;");
}

/** The editor's elements; the webview finds them by these ids. */
export function pageBody(text: WebviewText): string {
  return `  <div id="toolbar">
    <span id="status">${html(text.indexing)}</span>
    <span id="dirty"></span>
    <span id="saveIndicator" class="hidden"><span class="spinner"></span><span id="saveLabel">${html(text.saving)}</span></span>
    <button id="saveBtn" title="${html(text.saveShortcut)}">${html(text.save)}</button>
  </div>
  <div id="progressBar" class="indeterminate">
    <div id="progressFill"></div>
    <div id="progressLabel">${html(text.indexing)}</div>
  </div>
  <div id="searchBar" class="hidden">
    <div id="searchRow">
      <input id="searchInput" type="text" placeholder="${html(text.searchPlaceholder)}" />
      <label><input type="checkbox" id="caseSensitive" /> Aa</label>
      <label><input type="checkbox" id="wholeWord" /> &#10214;W&#10215;</label>
      <label><input type="checkbox" id="isRegex" /> .*</label>
      <span id="searchCount"></span>
      <button id="prevHit" title="${html(text.previousShortcut)}">&#9650;</button>
      <button id="nextHit" title="${html(text.nextShortcut)}">&#9660;</button>
      <button id="closeSearch" title="${html(text.closeShortcut)}">&#10005;</button>
    </div>
    <div id="searchProgressBar" class="mxs-mini-bar hidden">
      <div class="mxs-mini-fill"></div>
      <div class="mxs-mini-label">${html(formatText(text.searchingPercent, "0.0"))}</div>
    </div>
    <div id="replaceRow" class="hidden">
      <input id="replaceInput" type="text" placeholder="${html(text.replacePlaceholder)}" />
      <button id="replaceAllBtn" title="${html(text.replaceAll)}">${html(text.replaceAll)}</button>
      <span id="replaceProgress"></span>
    </div>
    <div id="replaceProgressBar" class="mxs-mini-bar hidden">
      <div class="mxs-mini-fill"></div>
      <div class="mxs-mini-label">${html(formatText(text.replacingPercent, "0.0"))}</div>
    </div>
  </div>
  <div id="gotoBar" class="hidden">
    <input id="gotoInput" type="text" inputmode="numeric" placeholder="${html(formatText(text.gotoPlaceholder, "…"))}" />
    <span id="gotoHint"></span>
    <button id="closeGoto" title="${html(text.closeShortcut)}">&#10005;</button>
  </div>
  <div id="replaceLockBanner">
    <span class="spinner"></span>
    <span>${html(text.replaceLock)}</span>
  </div>
  <div id="viewport" tabindex="0">
    <div id="spacer"></div>
    <div id="rendered"></div>
  </div>
`;
}
