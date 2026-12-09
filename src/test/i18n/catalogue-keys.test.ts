import ts from "typescript";
import { expect, it } from "vitest";
import { webviewText } from "../../protocol/webview-text";
import { catalogue } from "./catalogue-files";
import { parse, sources, walk, where } from "./source-text";

/** The English keys the host asks for: the literal first argument of every
 *  `t(…)` call, such as `vscode.l10n.t("…")` or `translator.t("…")`. */
function hostKeys(): Array<{ at: string; key: string }> {
  return sources().flatMap((file) => {
    const code = parse(file);
    const keys: Array<{ at: string; key: string }> = [];
    walk(code, (node) => {
      if (!ts.isCallExpression(node)) return;
      const callee = node.expression;
      const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : "";
      const [first] = node.arguments;
      if (name === "t" && first && ts.isStringLiteralLike(first)) keys.push({ at: where(code, node), key: first.text });
    });
    return keys;
  });
}

const english = catalogue("l10n/bundle.l10n.json");
const webviewKeys = Object.entries(webviewText).map(([name, key]) => ({ at: `webviewText.${name}`, key }));
const asked = [...hostKeys(), ...webviewKeys];

it("finds every word the extension asks for in the English bundle", () => {
  expect(asked.filter(({ key }) => !(key in english)).map(({ at, key }) => `${at}: ${key}`)).toEqual([]);
});

it("keeps no word in the bundles that nothing asks for", () => {
  const used = new Set(asked.map(({ key }) => key));
  expect(Object.keys(english).filter((key) => !used.has(key))).toEqual([]);
});

it("keys the English bundle by its own text", () => {
  expect(Object.entries(english).filter(([key, text]) => key !== text)).toEqual([]);
});
