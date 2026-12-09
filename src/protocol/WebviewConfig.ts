/** Set by the host in the page, before the webview's script runs, as
 *  `window[configGlobal]`. */
export interface WebviewConfig {
  bufferLines: number;
}

export const configGlobal = "HFV_CONFIG";
