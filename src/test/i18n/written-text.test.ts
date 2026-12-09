import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { repo } from "./catalogue-files";
import { dashesIn } from "./dashes";
import { parse, sources, writtenText } from "./source-text";

// The catalogues are checked by catalogues.test.ts. This checks what the
// extension writes itself: the strings of its sources, the release notes
// (the Marketplace's Changelog tab) and the README (its Marketplace page).

it("writes no dash as punctuation in the text its sources hold", () => {
  const wrong = sources()
    .flatMap((file) => writtenText(parse(file)))
    .filter(({ text }) => dashesIn(text).length > 0)
    .map(({ at, text }) => `${at}: ${text}`);
  expect(wrong).toEqual([]);
});

it.each(["CHANGELOG.md", "README.md"])("writes %s without a dash as punctuation", (file) => {
  // "## [0.1.4] - 2026-04-30" is the heading format CI writes on each release.
  const wrong = readFileSync(join(repo, file), "utf8")
    .split(/\r?\n/)
    .map((line, index) => ({ line: index + 1, text: line.replace(/^## \[[^\]]+\] - \d{4}-\d{2}-\d{2}$/, "") }))
    .filter(({ text }) => dashesIn(text).length > 0)
    .map(({ line, text }) => `${file}:${line}: ${text}`);
  expect(wrong).toEqual([]);
});
