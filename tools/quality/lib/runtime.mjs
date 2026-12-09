import { stripComments } from "./imports.mjs";

const scriptRuntime = [
  /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\*?|class|const|let|var|enum)\b/m,
  /^\s*export\s+(?!type\b)(?:\*|\{)/m,
  /^\s*export\s+default\b/m,
];
const dartRuntime = [/=>/, /\)\s*(?:async\s*\*?|sync\s*\*)?\s*\{/, /^\s*(?:final|const|var|late)\b[^;]*=/m];

export function hasRuntimeCode(text, language) {
  const source = stripComments(text);
  if (language === "ts" || language === "js") return scriptRuntime.some((pattern) => pattern.test(source));
  if (language === "dart") return dartRuntime.some((pattern) => pattern.test(source));
  return true;
}
