#!/usr/bin/env node
// Release notes out of CHANGELOG.md (release-flow skill):
//   node tools/extract-changelog.mjs 0.1.0          one section, "Unreleased" too
//   node tools/extract-changelog.mjs --since 0.1.1  every section newer, newest first
// Never prints an empty body, so a release body is never blank.

import fs from "node:fs";
import path from "node:path";

const file = path.resolve(process.cwd(), "CHANGELOG.md");
const headingRe = /^##\s+\[([^\]]+)\]/;

function emit(text) {
  process.stdout.write(text.replace(/\s*$/, "") + "\n");
  process.exit(0);
}

if (!fs.existsSync(file)) emit("No CHANGELOG.md found: release notes unavailable.");
const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);

const heads = [];
for (let i = 0; i < lines.length; i++) {
  const m = lines[i].match(headingRe);
  if (m) heads.push({ version: m[1], line: i });
}

function bodyAt(index) {
  const start = heads[index].line + 1;
  const end = index + 1 < heads.length ? heads[index + 1].line : lines.length;
  return lines.slice(start, end).join("\n").trim();
}

// A non-numeric part (the `x` of `0.0.x`) sorts below any number, so an old
// placeholder section never leaks into a range.
function cmp(a, b) {
  const pa = a.split("-")[0].split(".");
  const pb = b.split("-")[0].split(".");
  for (let i = 0; i < 3; i++) {
    const na = Number(pa[i] ?? 0);
    const nb = Number(pb[i] ?? 0);
    if (Number.isNaN(na) || Number.isNaN(nb)) return Number.isNaN(na) ? -1 : 1;
    if (na !== nb) return na - nb;
  }
  return 0;
}

const args = process.argv.slice(2);

if (args[0] === "--since") {
  const since = args[1] || "";
  const out = [];
  for (let h = 0; h < heads.length; h++) {
    const version = heads[h].version;
    if (version.toLowerCase() === "unreleased") continue;
    if (since && cmp(version, since) <= 0) break; // reached the previous release
    const text = bodyAt(h);
    if (text) out.push(text);
  }
  emit(out.join("\n\n").trim() || "No notable changes recorded.");
}

const target = (args[0] || "").toLowerCase();
if (!target) {
  console.error("Usage: extract-changelog.mjs <version|Unreleased> | --since <version>");
  process.exit(1);
}
const idx = heads.findIndex((h) => h.version.toLowerCase() === target);
if (idx === -1) emit(`Release notes for ${args[0]} are not yet available in CHANGELOG.md.`);
emit(bodyAt(idx) || `No notable changes recorded for ${args[0]}.`);
