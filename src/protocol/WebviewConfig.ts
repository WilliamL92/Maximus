import { WebviewText } from "./webview-text";

/** Set by the host in the page, before the webview's script runs, as
 *  `window[configGlobal]`. */
export interface WebviewConfig {
  bufferLines: number;
  /** The webview's words in the user's language; English fills any gap. */
  text?: Partial<WebviewText>;
}

export const configGlobal = "HFV_CONFIG";
