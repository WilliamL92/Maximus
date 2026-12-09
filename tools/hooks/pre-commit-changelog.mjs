#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import config from "../quality/config.mjs";
import { repoRoot } from "../quality/lib/files.mjs";
import { readHookInput } from "./hook-io.mjs";

const commitPattern = /(?:^|[\s;&|])git(?:\s+-\S+(?:\s+\S+)?)*\s+commit\b/;
const amendPattern = /git\s+commit[^&|;]*--amend/;

const command = String((await readHookInput())?.tool_input?.command ?? "");

if (commitPattern.test(command) && !amendPattern.test(command) && needsReminder()) {
  process.stdout.write(`${config.changelog.reminder.join("\n")}\n`);
}

function needsReminder() {
  try {
    const staged = execFileSync("git", ["diff", "--cached", "--name-only"], { cwd: repoRoot, encoding: "utf8" })
      .split(/\r?\n/)
      .filter(Boolean);
    return (
      staged.length > 0 &&
      !staged.includes("CHANGELOG.md") &&
      staged.some((file) => config.changelog.userVisible.some((pattern) => pattern.test(file)))
    );
  } catch {
    return false;
  }
}
