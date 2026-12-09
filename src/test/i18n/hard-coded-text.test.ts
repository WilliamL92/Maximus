import ts from "typescript";
import { expect, it } from "vitest";
import { parse, sources, walk, where } from "./source-text";

// A word typed into the code skips the catalogues and shows in English in
// every language. The webview writes the words of the table the host
// translates; the host's messages go through vscode.l10n.t (ADR 0012).

const shownProperties = new Set(["textContent", "innerText", "placeholder", "title", "ariaLabel"]);
const shownAttributes = new Set(["title", "placeholder", "aria-label", "alt"]);
const messageBox = /^show(?:Information|Warning|Error)Message$/;
// Two letters in a row: a lone one is a glyph to measure with, not a word.
const word = /\p{L}{2}/u;

/** The letters `node` writes itself: literal text, through conditionals,
 *  concatenations and template parts, but not what a call returns. */
function ownWords(node: ts.Node): string {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateExpression(node)) return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(" ");
  if (ts.isParenthesizedExpression(node)) return ownWords(node.expression);
  if (ts.isConditionalExpression(node)) return `${ownWords(node.whenTrue)} ${ownWords(node.whenFalse)}`;
  if (ts.isBinaryExpression(node)) return `${ownWords(node.left)} ${ownWords(node.right)}`;
  if (ts.isObjectLiteralExpression(node)) return node.properties.map((property) => (ts.isPropertyAssignment(property) ? ownWords(property.initializer) : "")).join(" ");
  return "";
}

/** The expressions whose text reaches the screen at `node`, if any. */
function shownAt(node: ts.Node): ts.Node[] {
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    const target = node.left;
    return ts.isPropertyAccessExpression(target) && shownProperties.has(target.name.text) ? [node.right] : [];
  }
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return [];
  const method = node.expression.name.text;
  const [first, second] = node.arguments;
  if (method === "setAttribute" && first && second && ts.isStringLiteralLike(first) && shownAttributes.has(first.text)) return [second];
  return messageBox.test(method) ? [...node.arguments] : [];
}

it("shows no word that skips the catalogues", () => {
  const typed = sources().flatMap((file) => {
    const code = parse(file);
    const found: string[] = [];
    walk(code, (node) => {
      for (const shown of shownAt(node)) {
        const words = ownWords(shown).trim();
        if (word.test(words)) found.push(`${where(code, shown)}: ${words}`);
      }
    });
    return found;
  });
  expect(typed).toEqual([]);
});
