#!/usr/bin/env node
// Writes one large log-like test file without holding it in memory.
// Usage: node tools/gen-huge.mjs <path> <size-in-MB>
import { streamWrite } from "./stream-write.mjs";

const out = process.argv[2] || "huge-test.log";
const sizeMB = parseInt(process.argv[3] || "500", 10);

function nextBatch(state) {
  const lines = [];
  for (let i = 0; i < 1000; i++) {
    state.line++;
    const noise = Math.random().toString(36).slice(2);
    lines.push(`${String(state.line).padStart(10, "0")}  lorem ipsum dolor sit amet ${noise} log entry id=${state.line}`);
  }
  return `${lines.join("\n")}\n`;
}

const state = await streamWrite(out, sizeMB * 1024 * 1024, nextBatch);
console.log(`Wrote ${out}: ${(state.written / 1024 / 1024).toFixed(1)} MB, ${state.line.toLocaleString()} lines.`);
