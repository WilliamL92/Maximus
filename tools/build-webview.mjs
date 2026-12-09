#!/usr/bin/env node
// Builds the webview: src/webview/main.ts and the CSS it imports become
// media/main.js and media/main.css, next to the highlight.js bundle.
// `--watch` rebuilds main.js and main.css on every change.
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { bundleHighlight } from "./bundle-highlight.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const options = {
  entryPoints: [path.join(root, "src", "webview", "main.ts")],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2020",
  outfile: path.join(root, "media", "main.js"),
  logLevel: "warning",
};

bundleHighlight(esbuild, root);
if (process.argv.includes("--watch")) {
  await (await esbuild.context(options)).watch();
} else {
  await esbuild.build(options);
}
