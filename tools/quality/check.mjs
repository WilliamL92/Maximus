#!/usr/bin/env node
import { allSourceFiles, changedSourceFiles, isChecked, toRepoPath } from "./lib/files.mjs";
import { checkFiles, checkProject, formatViolations } from "./run.mjs";

const args = process.argv.slice(2);
const changedOnly = args.includes("--changed");
const explicit = args.filter((arg) => !arg.startsWith("--"));

const files = changedOnly ? changedSourceFiles() : explicit.length > 0 ? resolve(explicit) : allSourceFiles();
const wholeProject = !changedOnly && explicit.length === 0;

if (explicit.length > 0 && files.length === 0) {
  console.error(`quality: no source file matches ${explicit.join(", ")}`);
  process.exit(1);
}

function resolve(paths) {
  const sources = allSourceFiles();
  const matched = paths
    .map(toRepoPath)
    .filter(Boolean)
    .flatMap((path) => (isChecked(path) ? [path] : sources.filter((file) => file.startsWith(`${path}/`))));
  return [...new Set(matched)];
}
const violations = [...checkFiles(files), ...(wholeProject ? await checkProject() : [])];

if (violations.length === 0) {
  console.log(`quality: ${files.length} files meet the engineering standard`);
} else {
  console.error(formatViolations(violations));
  console.error(`\nquality: ${violations.length} violation(s) across ${files.length} files`);
  process.exitCode = 1;
}
