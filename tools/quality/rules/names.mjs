import path from "node:path";
import config from "../config.mjs";

export function checkFileName(file, language) {
  const convention = config.fileNames[language];
  if (!convention) return [];
  const stem = path.posix.basename(file).split(".")[0];
  if (convention.pattern.test(stem)) return [];
  return [`${file}: file name "${stem}" breaks the ${language} convention — ${convention.rule}`];
}
