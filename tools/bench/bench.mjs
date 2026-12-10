#!/usr/bin/env node
// Times a built extension host on one file (performance skill, *Bench*):
//   node tools/bench/bench.mjs <out-dir> <file> [--replace]
// It edits, saves and (with --replace) rewrites the file: bench a copy.
import { performance } from "node:perf_hooks";
import { openEditor } from "./editor-driver.mjs";

const [outDir, file] = process.argv.slice(2);
if (!outDir || !file) {
  console.error("Usage: node tools/bench/bench.mjs <out-dir> <file> [--replace]");
  process.exit(1);
}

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

const middle = Math.floor(ready.totalLines / 2);
const edit = (message) => editor.request({ ...message, rev: editor.revision() }, (event) => event.type === "dirty");
const [original] = await readLines(middle, middle + 1);
await edit({ type: "edit", line: middle, content: [...original].reverse().join(""), prev: original });
await timed("save in place", editor.save);
const [shortened] = await readLines(middle + 10, middle + 11);
await edit({ type: "edit", line: middle + 10, content: "short", prev: shortened });
await timed("save surgical", editor.save);
const [toSplit] = await readLines(middle + 20, middle + 21);
const split = { fromLine: middle + 20, fromCol: 3, toLine: middle + 20, toCol: 3, expectFrom: toSplit };
await edit({ type: "editRange", ...split, replacement: "\nsplit\n", requestId: ++requestId });
await timed("save line count", editor.save);

if (process.argv.includes("--replace")) {
  editor.state.answer = "Replace All";
  const replace = { type: "confirmReplaceAll", query: "gamma", replacement: "GAMMA", isRegex: false, caseSensitive: true, wholeWord: false };
  await timed("Replace All", () => editor.request(replace, (e) => e.type === "replaceDone" || e.type === "replaceError"));
}
result["memory MB"] = Math.round(process.memoryUsage().rss / 1048576);
console.table(result);
process.exit(0);
