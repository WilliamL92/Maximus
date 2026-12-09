#!/usr/bin/env node
// Writes one large test file per format the viewer colors (highlight.js and
// the delimited renderer), streamed so memory stays flat.
//   node tools/gen-multi.mjs [--out=samples] [--size=200] [--formats=json,csv,js,ts,log,ndjson]
import fs from "node:fs";
import path from "node:path";
import { formats } from "./sample-formats.mjs";
import { streamWrite } from "./stream-write.mjs";

function parseArgs(argv) {
  const args = { outDir: "samples", sizeMB: 200, formats: Object.keys(formats) };
  for (const arg of argv.slice(2)) {
    const match = /^--([^=]+)=(.*)$/.exec(arg);
    if (!match) continue;
    if (match[1] === "out") args.outDir = match[2];
    else if (match[1] === "size") args.sizeMB = parseInt(match[2], 10) || args.sizeMB;
    else if (match[1] === "formats") args.formats = match[2].split(",").map((s) => s.trim()).filter(Boolean);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv);
  const targetBytes = args.sizeMB * 1024 * 1024;
  await fs.promises.mkdir(args.outDir, { recursive: true });
  console.log(`Generating in "${args.outDir}" (~${args.sizeMB} MB per file)\n`);
  for (const name of args.formats) {
    const format = formats[name];
    if (!format) {
      console.warn(`  - unknown format: ${name} (skipped)`);
      continue;
    }
    const out = path.join(args.outDir, `huge.${format.ext}`);
    const started = Date.now();
    process.stdout.write(`  - ${name.padEnd(7)} -> ${out} ... `);
    const state = await streamWrite(out, targetBytes, format.makeNext());
    const mb = (state.written / 1024 / 1024).toFixed(1);
    console.log(`${mb} MB, ${state.line.toLocaleString()} lines, ${Date.now() - started} ms`);
  }
  console.log("\nDone.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
