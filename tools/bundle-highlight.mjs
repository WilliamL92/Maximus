// Bundles a subset of highlight.js into media/highlight.min.js (an IIFE that
// sets window.hljs) and copies its github-dark theme to media/highlight.css.
// Every language kept is stateless line by line in highlight.js, so the cost
// of coloring a line stays O(line length) whatever the file size; the
// extension-to-language table lives in src/domain/language/.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const languages = [
  "json", "yaml", "xml", "ini", "properties", "markdown", "diff",
  "sql", "bash", "powershell", "dockerfile", "makefile",
  "css", "scss", "less",
  "javascript", "typescript", "python", "java", "kotlin", "scala",
  "go", "rust", "c", "cpp", "csharp", "swift", "objectivec",
  "php", "ruby", "perl", "lua", "r", "dart", "groovy",
];

function writeFallback(mediaDir, reason) {
  console.warn(`[prepare-media] ${reason}: syntax coloring disabled.`);
  fs.writeFileSync(path.join(mediaDir, "highlight.min.js"), "window.hljs = null;");
  fs.writeFileSync(path.join(mediaDir, "highlight.css"), "");
}

function entrySource(highlightRoot) {
  const lines = ["const hljs = require('highlight.js/lib/core');"];
  for (const language of languages) {
    if (!fs.existsSync(path.join(highlightRoot, "lib", "languages", `${language}.js`))) continue;
    const module = JSON.stringify(`highlight.js/lib/languages/${language}`);
    lines.push(`hljs.registerLanguage(${JSON.stringify(language)}, require(${module}));`);
  }
  lines.push("window.hljs = hljs;", "");
  return lines.join("\n");
}

function themeCss(highlightRoot) {
  for (const name of ["github-dark.min.css", "github-dark.css", "default.min.css"]) {
    const file = path.join(highlightRoot, "styles", name);
    if (fs.existsSync(file)) return fs.readFileSync(file, "utf8");
  }
  return "";
}

function installedHighlightRoot() {
  try {
    return path.dirname(fileURLToPath(import.meta.resolve("highlight.js/package.json")));
  } catch {
    return null;
  }
}

/** Writes media/highlight.min.js and media/highlight.css under `root`. */
export function bundleHighlight(esbuild, root) {
  const mediaDir = path.join(root, "media");
  const highlightRoot = installedHighlightRoot();
  fs.mkdirSync(mediaDir, { recursive: true });
  if (!highlightRoot) return writeFallback(mediaDir, "highlight.js missing, run `npm install` first");
  const entry = path.join(root, "tools", "hljs-entry.js");
  fs.writeFileSync(entry, entrySource(highlightRoot));
  try {
    esbuild.buildSync({
      entryPoints: [entry],
      bundle: true,
      minify: true,
      format: "iife",
      platform: "browser",
      target: "es2020",
      outfile: path.join(mediaDir, "highlight.min.js"),
      logLevel: "warning",
    });
  } finally {
    fs.rmSync(entry, { force: true });
  }
  fs.writeFileSync(path.join(mediaDir, "highlight.css"), themeCss(highlightRoot));
}
