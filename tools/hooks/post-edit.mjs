#!/usr/bin/env node
import { exists, isChecked } from "../quality/lib/files.mjs";
import { checkFiles, formatViolations } from "../quality/run.mjs";
import { block, editedRepoPath, readHookInput, rememberEdit } from "./hook-io.mjs";

const input = await readHookInput();
const relPath = editedRepoPath(input);

if (relPath && isChecked(relPath) && exists(relPath)) {
  rememberEdit(input, relPath);
  const violations = checkFiles([relPath]);
  if (violations.length > 0) {
    block(`Engineering standard broken by this edit — fix it before moving on:\n${formatViolations(violations)}`);
  }
}
