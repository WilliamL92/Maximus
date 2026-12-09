import path from "node:path";
import config from "../config.mjs";

const scriptPatterns = [
  /\b(?:import|export)\s+(?:type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?["']([^"']+)["']/g,
  /\bimport\(\s*["']([^"']+)["']\s*\)/g,
  /\brequire\(\s*["']([^"']+)["']\s*\)/g,
];
const dartPattern = /^\s*(?:import|export|part)\s+["']([^"']+)["']/gm;
const rustUsePattern = /^\s*(?:pub(?:\([^)]*\))?\s+)?use\s+([^;]+);/gm;
const rustCratePattern = /\bcrate::([a-z_][a-z0-9_]*)/g;

export function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");
}

export function extractImports(file, text, language) {
  const source = stripComments(text);
  if (language === "ts" || language === "js") {
    return captures(source, scriptPatterns).map((spec) => resolveScript(file, spec));
  }
  if (language === "dart") return captures(source, [dartPattern]).map((spec) => resolveDart(file, spec));
  if (language === "rust") return rustImports(source);
  return [];
}

function captures(source, patterns) {
  return patterns.flatMap((pattern) => [...source.matchAll(pattern)].map((match) => match[1]));
}

function internal(spec, targetPath) {
  return { kind: "internal", spec, path: targetPath };
}

function external(spec) {
  return { kind: "external", spec };
}

function relativeTo(file, spec) {
  return path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
}

function resolveScript(file, spec) {
  const alias = Object.entries(config.aliases ?? {}).find(([prefix]) => spec.startsWith(prefix));
  if (alias) return internal(spec, alias[1] + spec.slice(alias[0].length));
  return spec.startsWith(".") ? internal(spec, relativeTo(file, spec)) : external(spec);
}

function resolveDart(file, spec) {
  const self = `package:${config.dartPackage}/`;
  if (spec.startsWith(self)) return internal(spec, `lib/${spec.slice(self.length)}`);
  if (spec.startsWith("package:") || spec.startsWith("dart:")) return external(spec);
  return internal(spec, relativeTo(file, spec));
}

function rustImports(source) {
  const modules = [...source.matchAll(rustCratePattern)].map((match) =>
    internal(`crate::${match[1]}`, `${config.rustCrateRoot}${match[1]}/`),
  );
  const crates = [...source.matchAll(rustUsePattern)]
    .map((match) => match[1].replace(/\s+/g, " ").trim())
    .filter((tree) => !/^(?:crate|self|super)\b/.test(tree))
    .map(external);
  return [...modules, ...crates];
}
