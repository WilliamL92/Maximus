#!/usr/bin/env node
// `npm run watch`: rebuilds the extension host and the webview (esbuild)
// whenever a source file changes, and reports type errors as they appear.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tsc = path.join(root, "node_modules", "typescript", "bin", "tsc");
const run = (args) => spawn(process.execPath, args, { cwd: root, stdio: "inherit" });

run([path.join(root, "tools", "build-host.mjs"), "--watch"]);
run([path.join(root, "tools", "build-webview.mjs"), "--watch"]);
run([tsc, "--watch", "--preserveWatchOutput", "-p", "tsconfig.json"]);
