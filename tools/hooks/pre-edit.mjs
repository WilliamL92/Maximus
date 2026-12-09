#!/usr/bin/env node
import config from "../quality/config.mjs";
import { isCommitted } from "../quality/lib/files.mjs";
import { block, editedRepoPath, readHookInput } from "./hook-io.mjs";

const relPath = editedRepoPath(await readHookInput());
const guard = relPath && (config.protectedPaths ?? []).find(({ pattern }) => pattern.test(relPath));

if (guard && (!guard.onceCommitted || isCommitted(relPath))) {
  block(`${relPath} is protected: ${guard.reason}`);
}
