import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const repo = resolve(__dirname, "../../..");
export const languages = ["fr", "de", "es", "ja", "zh-cn"] as const;

export type Catalogue = Record<string, string>;

export function readJson(relativePath: string): unknown {
  return JSON.parse(readFileSync(join(repo, relativePath), "utf8"));
}

/** A catalogue file: an object of strings, or a test failure naming it. */
export function catalogue(relativePath: string): Catalogue {
  const value = readJson(relativePath);
  const isCatalogue =
    typeof value === "object" && value !== null && Object.values(value).every((text) => typeof text === "string");
  if (!isCatalogue) throw new Error(`${relativePath} is not an object of strings`);
  return value as Catalogue;
}

/** The two families of catalogues: VS Code's l10n bundles (host and webview
 *  words, keyed by the English text) and the manifest's package.nls. */
export const families = [
  { name: "l10n bundle", english: "l10n/bundle.l10n.json", of: (language: string) => `l10n/bundle.l10n.${language}.json` },
  { name: "package.nls", english: "package.nls.json", of: (language: string) => `package.nls.${language}.json` },
];

export function placeholdersOf(text: string): string {
  return (text.match(/\{\d+\}/g) ?? []).sort().join(",");
}
