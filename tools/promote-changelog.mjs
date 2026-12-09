#!/usr/bin/env node
// Renames CHANGELOG.md's `## [Unreleased]` to `## [<version>] - <date>` under a
// fresh empty one (release-flow skill). A version that already holds a date
// gets none added. An empty [Unreleased] is a no-op, so CI commits nothing.

import fs from "node:fs";
import path from "node:path";

const version = process.argv[2];
if (!version) {
  console.error("Usage: promote-changelog.mjs <version>");
  process.exit(1);
}

const file = path.resolve(process.cwd(), "CHANGELOG.md");
if (!fs.existsSync(file)) {
  console.error("No CHANGELOG.md found: nothing to promote.");
  process.exit(0);
}

const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
const headingRe = /^##\s+\[([^\]]+)\]/;

let start = -1;
let end = lines.length;
for (let i = 0; i < lines.length; i++) {
  const m = lines[i].match(headingRe);
  if (!m) continue;
  if (start === -1) {
    if (m[1].toLowerCase() === "unreleased") start = i;
    continue;
  }
  end = i;
  break;
}

if (start === -1) {
  console.error("No [Unreleased] section found: nothing to promote.");
  process.exit(0);
}

const body = lines
  .slice(start + 1, end)
  .join("\n")
  .trim();
if (!body) {
  console.log("[Unreleased] is empty: nothing to promote.");
  process.exit(0);
}

const hasDate = /\d{4}-\d{2}-\d{2}/.test(version);
const date = new Date().toISOString().slice(0, 10);
const releasedHeading = hasDate ? `## [${version}]` : `## [${version}] - ${date}`;

const promoted = [
  ...lines.slice(0, start),
  "## [Unreleased]",
  "",
  releasedHeading,
  "",
  body,
  "",
  ...lines.slice(end),
]
  .join("\n")
  .replace(/\n{3,}/g, "\n\n")
  .replace(/\s*$/, "\n");

fs.writeFileSync(file, promoted);
console.log(`Promoted [Unreleased] → ${releasedHeading}`);
