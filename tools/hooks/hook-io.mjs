import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { repoRoot, toRepoPath } from "../quality/lib/files.mjs";

export async function readHookInput() {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function editedRepoPath(input) {
  const target = input?.tool_input?.file_path ?? input?.tool_input?.notebook_path;
  return typeof target === "string" ? toRepoPath(target) : null;
}

export function block(message) {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

function ledgerPath(input) {
  const session = String(input?.session_id ?? "unknown").replace(/[^\w-]/g, "");
  return path.join(tmpdir(), "claude-quality", `${path.basename(repoRoot)}-${session}.txt`);
}

export function rememberEdit(input, relPath) {
  const ledger = ledgerPath(input);
  mkdirSync(path.dirname(ledger), { recursive: true });
  appendFileSync(ledger, `${relPath}\n`);
}

export function editsThisSession(input) {
  const ledger = ledgerPath(input);
  if (!existsSync(ledger)) return [];
  return [...new Set(readFileSync(ledger, "utf8").split("\n").filter(Boolean))];
}
