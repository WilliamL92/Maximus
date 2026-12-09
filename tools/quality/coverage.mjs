#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import config from "./config.mjs";
import { allSourceFiles, isTest, languageOf, matchesAny, readSource, repoRoot } from "./lib/files.mjs";
import { hasRuntimeCode } from "./lib/runtime.mjs";
import { classifyLines } from "./rules/comments.mjs";

const settings = config.coverage;
const lcovPath = path.join(repoRoot, settings.lcov);
if (!existsSync(lcovPath)) {
  console.error(`coverage: ${settings.lcov} not found — run the test suite with coverage first`);
  process.exit(1);
}

const measured = parseLcov(readFileSync(lcovPath, "utf8"));
const scope = allSourceFiles().filter(
  (file) =>
    settings.include.some((prefix) => file.startsWith(prefix)) &&
    !isTest(file) &&
    !matchesAny(settings.exclude, file),
);
const rows = scope.map((file) => measured.get(file) ?? unloaded(file));
const total = rows.reduce(
  (sum, row) => ({ lf: sum.lf + row.lf, lh: sum.lh + row.lh, brf: sum.brf + row.brf, brh: sum.brh + row.brh }),
  { lf: 0, lh: 0, brf: 0, brh: 0 },
);
if (total.lf === 0) {
  console.error(`coverage: nothing measurable under ${settings.include.join(", ")} — the scope is misconfigured`);
  process.exit(1);
}
const linePercent = percent(total.lh, total.lf);
const branchPercent = total.brf === 0 ? null : percent(total.brh, total.brf);

rows
  .filter((row) => row.lf > 0)
  .sort((a, b) => a.lh / a.lf - b.lh / b.lf)
  .slice(0, 10)
  .forEach((row) => console.log(`  ${percent(row.lh, row.lf).toFixed(1).padStart(5)}%  ${row.file}`));
console.log(
  `coverage (${settings.include.join(", ")}): lines ${linePercent.toFixed(1)}% (min ${settings.lines}%)` +
    (branchPercent === null ? "" : `, branches ${branchPercent.toFixed(1)}% (min ${settings.branches}%)`),
);
if (linePercent < settings.lines || (branchPercent !== null && branchPercent < settings.branches)) {
  console.error("coverage: below the 80/20 gate — test the critical paths of the uncovered files above");
  process.exitCode = 1;
}

function parseLcov(text) {
  const records = new Map();
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("SF:")) {
      current = { file: normalize(line.slice(3)), lf: 0, lh: 0, brf: 0, brh: 0 };
    } else if (current && /^(?:LF|LH|BRF|BRH):/.test(line)) {
      const [key, value] = line.split(":");
      current[key.toLowerCase()] = Number(value);
    } else if (line === "end_of_record" && current) {
      records.set(current.file, current);
      current = null;
    }
  }
  return records;
}

function normalize(recorded) {
  const absolute = path.resolve(repoRoot, settings.root ?? "", recorded);
  const relative = path.relative(repoRoot, absolute).split(path.sep).join("/");
  return (settings.pathMap ?? []).reduce((mapped, [from, to]) => mapped.replace(from, to), relative);
}

function unloaded(file) {
  const text = readSource(file);
  const language = languageOf(file);
  const lf = hasRuntimeCode(text, language) ? classifyLines(text, language).code : 0;
  return { file, lf, lh: 0, brf: 0, brh: 0 };
}

function percent(hit, found) {
  return found === 0 ? 100 : (100 * hit) / found;
}
