#!/usr/bin/env node
// Times a built extension host on one file (performance skill, *Bench*):
//   node tools/bench/bench.mjs <out-dir> <file> [--replace] [--json]
// It edits, saves and (with --replace) rewrites the file: bench a copy.
// --json prints one line of JSON instead of a table (readme-bench.mjs).
import { performance } from "node:perf_hooks";
import { openEditor } from "./editor-driver.mjs";

const [outDir, file] = process.argv.slice(2);
if (!outDir || !file) {
  console.error("Usage: node tools/bench/bench.mjs <out-dir> <file> [--replace] [--json]");
  process.exit(1);
}

// The workers are threads of this process: their memory counts too.
let peakBytes = 0;
setInterval(() => (peakBytes = Math.max(peakBytes, process.memoryUsage().rss)), 20).unref();

const searches = [
  ["literal", { query: "délta" }],
  ["rare", { query: "id=12345678 " }],
  ["regex", { query: "id=\\d+77 ", isRegex: true }],
  ["case + word", { query: "Alpha", caseSensitive: true, wholeWord: true }],
];
const result = {};
let requestId = 0;

async function timed(name, run) {
  const start = performance.now();
  const value = await run();
  result[name] = Math.round(performance.now() - start);
  return value;
}

const editor = await timed("open", () => openEditor(outDir, file));
const ready = editor.opened.find((event) => event.type === "ready");
if (!ready) throw new Error(`open failed: ${JSON.stringify(editor.opened.at(-1))}`);
for (const [name, query] of searches) {
  const id = ++requestId;
  const search = { type: "search", requestId: id, isRegex: false, caseSensitive: false, wholeWord: false, ...query };
  await timed(name, () => editor.request(search, (event) => event.type === "searchDone" && event.requestId === id));
}

const readLines = async (start, end) => {
  const id = ++requestId;
  const answer = await editor.request({ type: "requestLines", start, end, requestId: id }, (e) => e.requestId === id);
  return answer.at(-1).lines;
};
await timed("200 reads", async () => {
  for (let i = 0; i < 200; i++) {
    const line = Math.floor((((i * 7919) % 200) / 200) * (ready.totalLines - 100));
    await readLines(line, line + 60);
  }
});

// Ctrl+D past the screen: the median of ten next matches, all over the file.
const nextMatch = [];
for (let i = 1; i <= 10; i++) {
  const line = Math.floor((i / 11) * ready.totalLines);
  const id = ++requestId;
  const find = { type: "findNext", requestId: id, query: "gamma", caseSensitive: true, wholeWord: true, fromLine: line, fromCol: 0, untilLine: line, untilCol: 0 };
  const start = performance.now();
  await editor.request(find, (event) => event.type === "nextMatch" && event.requestId === id);
  nextMatch.push(performance.now() - start);
}
result["next match"] = Math.round(nextMatch.sort((a, b) => a - b)[5] * 10) / 10;

const middle = Math.floor(ready.totalLines / 2);
const edit = (message) => editor.request({ ...message, rev: editor.revision() }, (event) => event.type === "dirty");
const [original] = await readLines(middle, middle + 1);
await edit({ type: "edit", line: middle, content: [...original].reverse().join(""), prev: original });
await timed("save in place", editor.save);
const [shortened] = await readLines(middle + 10, middle + 11);
await edit({ type: "edit", line: middle + 10, content: "short", prev: shortened });
await timed("save shorter line", editor.save);
const [toSplit] = await readLines(middle + 20, middle + 21);
const split = { fromLine: middle + 20, fromCol: 3, toLine: middle + 20, toCol: 3, expectFrom: toSplit };
await edit({ type: "editRange", ...split, replacement: "\nsplit\n", requestId: ++requestId });
await timed("save line split", editor.save);

if (process.argv.includes("--replace")) {
  editor.state.answer = "Replace All";
  const replace = { type: "confirmReplaceAll", query: "gamma", replacement: "GAMMA", isRegex: false, caseSensitive: true, wholeWord: false };
  await timed("Replace All", () => editor.request(replace, (e) => e.type === "replaceDone" || e.type === "replaceError"));
}
result["peak memory MB"] = Math.round(peakBytes / 1048576);
if (process.argv.includes("--json")) console.log(JSON.stringify(result));
else console.table(result);
process.exit(0);
