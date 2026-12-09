import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { repo } from "./catalogue-files";

const src = join(repo, "src");

/** Production sources: tests, the test helpers and declarations left out. */
export function sources(dir = src): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "__tests__" || path === join(src, "test") ? [] : sources(path);
    return /\.ts$/.test(entry.name) && !/\.(?:test|d)\.ts$/.test(entry.name) ? [path] : [];
  });
}

export function parse(file: string): ts.SourceFile {
  return ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
}

export function where(code: ts.SourceFile, node: ts.Node): string {
  return `${relative(repo, code.fileName).replace(/\\/g, "/")}:${code.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
}

export function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

/** Every piece of text a source file writes: strings and template parts. */
export function writtenText(code: ts.SourceFile): Array<{ at: string; text: string }> {
  const found: Array<{ at: string; text: string }> = [];
  walk(code, (node) => {
    const isText =
      ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node);
    if (isText) found.push({ at: where(code, node), text: node.text });
  });
  return found;
}
