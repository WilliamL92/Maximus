#!/usr/bin/env node
// The fingerprint of the code the README's performance table measures: its
// tokens, comments and spacing aside. `npm run bench:readme` writes it into
// the README, and a test fails once the code no longer matches (ADR 0017).
//   node tools/bench/hot-path.mjs   prints it
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** Opening, indexing, reading, searching, Ctrl+D, saving, Replace All, and
 *  the bench that times them. */
const measured = [
  "src/adapters/workers",
  "src/adapters/bytes",
  "src/adapters/fs",
  "src/domain/index",
  "src/domain/search",
  "src/domain/save",
  "src/domain/overlay",
  ...["OpenDocument", "ReadLines", "RunSearch", "FindNext", "SaveDocument", "DiskCheck", "FileAccess", "ReplaceAll"].map(
    (name) => `src/application/use-cases/${name}.ts`,
  ),
  "src/composition/host-ports.ts",
  ...["bench", "editor-driver", "stand-in-vscode", "bench-file"].map((name) => `tools/bench/${name}.mjs`),
  "tools/stream-write.mjs",
];

function sourcesIn(entry) {
  if (!statSync(path.join(root, entry)).isDirectory()) return [entry];
  return readdirSync(path.join(root, entry))
    .filter((name) => name !== "__tests__")
    .flatMap((name) => sourcesIn(`${entry}/${name}`))
    .filter((file) => /\.(?:ts|mjs)$/.test(file));
}

export function hotPathFingerprint() {
  const hash = createHash("sha256");
  for (const file of measured.flatMap(sourcesIn).sort()) {
    hash.update(`${file}\0`);
    const text = readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
    const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, text);
    for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
      hash.update(`${scanner.getTokenText()}\0`);
    }
  }
  return hash.digest("hex").slice(0, 16);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(hotPathFingerprint());
