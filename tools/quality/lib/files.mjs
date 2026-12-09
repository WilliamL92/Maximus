import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import config from "../config.mjs";

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export function toRepoPath(file) {
  if (!file) return null;
  const relative = path.relative(repoRoot, path.resolve(repoRoot, file));
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return relative.split(path.sep).join("/");
}

export function matchesAny(patterns, relPath) {
  return (patterns ?? []).some((pattern) => pattern.test(relPath));
}

export function languageOf(relPath) {
  const entry = Object.entries(config.languages).find(([, pattern]) => pattern.test(relPath));
  return entry ? entry[0] : null;
}

export function isChecked(relPath) {
  return (
    languageOf(relPath) !== null &&
    !matchesAny(config.generated, relPath) &&
    !matchesAny(config.ignored, relPath)
  );
}

export function isTest(relPath) {
  return matchesAny(config.tests, relPath);
}

export function exists(relPath) {
  return existsSync(path.join(repoRoot, relPath));
}

export function readSource(relPath) {
  return readFileSync(path.join(repoRoot, relPath), "utf8");
}

export function gitFiles([command, ...args]) {
  const output = execFileSync("git", [command, "-z", ...args], { cwd: repoRoot, encoding: "utf8" });
  return output.split("\0").filter(Boolean);
}

export function allSourceFiles() {
  const listed = gitFiles(["ls-files", "--cached", "--others", "--exclude-standard"]);
  return [...new Set(listed)].filter((file) => isChecked(file) && exists(file));
}

export function changedSourceFiles() {
  const changed = [
    ...gitFiles(["diff", "--name-only", "HEAD"]),
    ...gitFiles(["ls-files", "--others", "--exclude-standard"]),
  ];
  return [...new Set(changed)].filter((file) => isChecked(file) && exists(file));
}

export function isCommitted(relPath) {
  return gitFiles(["ls-tree", "-r", "--name-only", "HEAD", "--", relPath]).length > 0;
}
