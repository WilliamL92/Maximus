#!/usr/bin/env node
import config from "../quality/config.mjs";
import { exists, isChecked } from "../quality/lib/files.mjs";
import { checkFiles, formatViolations } from "../quality/run.mjs";
import { block, editsThisSession, readHookInput } from "./hook-io.mjs";

const input = await readHookInput();

if (!input.stop_hook_active) {
  const touched = editsThisSession(input).filter((file) => isChecked(file) && exists(file));
  const violations = checkFiles(touched);
  if (violations.length > 0) {
    block(
      `Files edited in this session break the engineering standard:\n${formatViolations(violations)}\n` +
        `Fix them, then run the full gate: ${config.fullCheck}`,
    );
  }
}
