#!/usr/bin/env node
// Writes the bench's file: numbered lines mixing the words the bench looks
// for (accented, Japanese, regex characters), memory flat at any size.
//   node tools/bench/bench-file.mjs <path> <size-in-MB>
import { streamWrite } from "../stream-write.mjs";

const words = ["alpha", "Alpha", "alphabet", "beta", "gamma", "délta", "日本語", "x_alpha", "ALPHA", "foo(bar)"];
const [out, megabytes] = process.argv.slice(2);
if (!out || !megabytes) {
  console.error("Usage: node tools/bench/bench-file.mjs <path> <size-in-MB>");
  process.exit(1);
}

function nextBatch(state) {
  const lines = [];
  for (let i = 0; i < 50000; i++, state.line++) {
    const n = state.line;
    lines.push(`line ${String(n).padStart(9, "0")} ${words[n % 10]} ${words[(n * 7) % 10]} id=${n} $1 end`);
  }
  return `${lines.join("\n")}\n`;
}

const state = await streamWrite(out, Number(megabytes) * 1024 * 1024, nextBatch);
console.log(`Wrote ${out}: ${(state.written / 1048576).toFixed(1)} MB, ${state.line.toLocaleString("en")} lines.`);
