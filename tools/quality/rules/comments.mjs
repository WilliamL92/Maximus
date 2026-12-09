import config from "../config.mjs";

const directivePattern =
  /^(?:\/\/\/?\s*(?:@vitest-environment|eslint-|ignore:|ignore_for_file:|<reference|prettier-ignore|v8 ignore|coverage:ignore|dart format)|\/\*\s*(?:eslint|v8 ignore|istanbul ignore)|#!)/;

const codeLikePatterns = [
  /^(?:import|export|const|let|var|return|if|else|for|while|switch|case|function|class|await|final|late|void|fn|pub|use|impl|struct|enum|match|mod|try|catch|throw|new)\b.*[;{}()]$/,
  /^[\w$.[\]]+\s*\(.*\)\s*;$/,
  /^[\w$.[\]]+\s*=[^=].*;$/,
  /^[}\])]+;?$/,
];

const lineCommentPrefixes = { css: [], hcl: ["#", "//"] };

export function classifyLines(text, language) {
  let inBlock = false;
  const prefixes = lineCommentPrefixes[language] ?? ["//"];
  const counts = { code: 0, comments: 0, commentedOut: [] };
  text.split(/\r\n|\r|\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (line === "") return;
    if (inBlock) {
      counts.comments += 1;
      inBlock = !line.includes("*/");
    } else if (directivePattern.test(line)) {
      counts.code += 1;
    } else if (line.startsWith("/*")) {
      counts.comments += 1;
      inBlock = !line.includes("*/");
    } else if (prefixes.some((prefix) => line.startsWith(prefix))) {
      counts.comments += 1;
      if (line.startsWith("//") && isCommentedOutCode(line)) counts.commentedOut.push(index + 1);
    } else {
      counts.code += 1;
    }
  });
  return counts;
}

function isCommentedOutCode(line) {
  if (line.startsWith("///") || line.startsWith("//!")) return false;
  const body = line.replace(/^\/\/\s?/, "").trim();
  return codeLikePatterns.some((pattern) => pattern.test(body));
}

export function checkComments(file, text, language) {
  const { code, comments, commentedOut } = classifyLines(text, language);
  const violations = commentedOut.map(
    (line) => `${file}:${line} commented-out code — delete it, git keeps the history`,
  );
  const total = code + comments;
  const ratio = total === 0 ? 0 : comments / total;
  if (total >= config.commentRatioMinLines && ratio > config.maxCommentRatio) {
    violations.push(
      `${file}: ${Math.round(ratio * 100)}% comment lines (max ${config.maxCommentRatio * 100}%) — names carry the what; keep only non-obvious whys`,
    );
  }
  return violations;
}
