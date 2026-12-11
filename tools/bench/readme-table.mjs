// The README's performance table (ADR 0017): what `npm run bench:readme`
// measured, laid out between the README's readme-bench markers.
import { cpus, release, totalmem } from "node:os";

const rows = [
  ["open", "Open (every line indexed)"],
  ["literal", "Search a common word"],
  ["rare", "Search a rare text"],
  ["regex", "Search a regular expression"],
  ["case + word", "Search with case and whole word"],
  ["next match", "`Ctrl+D` to a match off screen"],
  ["200 reads", "200 jumps through the file"],
  ["save in place", "Save a line of the same length"],
  ["save shorter line", "Save a shorter line"],
  ["save line split", "Save a line split in two"],
  ["Replace All", "Replace All"],
  ["peak memory MB", "Peak memory"],
];
const marked = /<!-- readme-bench[\s\S]*?<!-- \/readme-bench -->/;

/** The release the README's table compares with, if it has a table. */
export function baselineIn(readme) {
  return /<!-- readme-bench since (\S+),/.exec(readme)?.[1];
}

function shown(name, value) {
  if (name.endsWith("MB")) return value >= 1024 ? `${(value / 1024).toFixed(1)} GB` : `${value} MB`;
  if (value >= 1000) return `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)} s`;
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ms`;
}

function cell(name, before, after) {
  const gain = before / Math.max(after, 0.1);
  return `${shown(name, before)} → ${shown(name, after)} (${gain >= 10 ? Math.round(gain) : gain.toFixed(1)}×)`;
}

function machine() {
  const system = release().toLowerCase().includes("microsoft") ? "Linux on WSL 2" : process.platform;
  const model = cpus()[0].model.replace(/ with .*$/, "").trim();
  return `${model}, ${cpus().length} threads, ${Math.round(totalmem() / 2 ** 30)} GB of memory, ${system}`;
}

/** The marked section, from the best of each build: `best["<size>:before"]`
 *  and `best["<size>:after"]`, one value per bench step. */
export function tableSection({ since, fingerprint, sizes, rounds, best }) {
  const version = since.replace(/^v/, "");
  const files = sizes.map((size) => `${size} GB`);
  return [
    `<!-- readme-bench since ${since}, hot path: ${fingerprint} -->`,
    `How much faster this version is than version ${version}, on log files of ${files.slice(0, -1).join(", ")} and ${files[files.length - 1]}. Each cell reads: version ${version} → this version (how many times faster, or smaller for memory).`,
    "",
    `| Operation | ${files.join(" | ")} |`,
    `| --- | ${sizes.map(() => "---").join(" | ")} |`,
    ...rows.map(([name, label]) => `| ${label} | ${sizes.map((size) => cell(name, best[`${size}:before`][name], best[`${size}:after`][name])).join(" | ")} |`),
    "",
    `Measured on ${new Date().toISOString().slice(0, 10)} with \`npm run bench:readme\`, the best of ${rounds} runs, on one machine: ${machine()}.`,
    "<!-- /readme-bench -->",
  ].join("\n");
}

export function intoReadme(readme, section) {
  if (!marked.test(readme)) throw new Error("README.md has no <!-- readme-bench --> section to fill.");
  return readme.replace(marked, () => section);
}
