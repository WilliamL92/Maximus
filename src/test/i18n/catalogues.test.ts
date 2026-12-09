import { describe, expect, it } from "vitest";
import { catalogue, families, languages, placeholdersOf, readJson } from "./catalogue-files";
import { dashesIn } from "./dashes";

/** Key names stay as printed on the keyboard in some languages. */
const keyNames = /^(?:(?:Ctrl|Shift|Alt)\+)*(?:Enter|Esc|[A-Z])$/;

/** Keys of `table` whose text `wrong` flags. */
function keysWhere(table: Record<string, string>, wrong: (text: string) => boolean): string[] {
  return Object.entries(table)
    .filter(([, text]) => wrong(text))
    .map(([key]) => key);
}

describe.each(families)("$name", (family) => {
  const english = catalogue(family.english);

  it("writes English without a dash as punctuation or an empty message", () => {
    expect(keysWhere(english, (text) => dashesIn(text).length > 0 || text.trim() === "")).toEqual([]);
  });

  describe.each(languages)("%s", (language) => {
    const translated = catalogue(family.of(language));

    it("holds exactly the English keys", () => {
      expect(Object.keys(translated).sort()).toEqual(Object.keys(english).sort());
    });

    it("keeps every placeholder", () => {
      const lost = Object.keys(english).filter((key) => placeholdersOf(translated[key] ?? "") !== placeholdersOf(english[key]));
      expect(lost).toEqual([]);
    });

    it("leaves no message empty or in English", () => {
      expect(keysWhere(translated, (text) => text.trim() === "")).toEqual([]);
      const untranslated = Object.keys(english).filter(
        (key) => /[a-z]{4}/i.test(english[key]) && !keyNames.test(english[key]) && translated[key] === english[key],
      );
      expect(untranslated).toEqual([]);
    });

    it("uses no dash as punctuation", () => {
      expect(keysWhere(translated, (text) => dashesIn(text).length > 0)).toEqual([]);
    });

    if (language === "fr") {
      it("puts a no-break space before ? ! : ;", () => {
        expect(keysWhere(translated, (text) => / [?!:;]/.test(text))).toEqual([]);
      });
    }
  });
});

it("translates every %key% of the manifest", () => {
  const english = catalogue("package.nls.json");
  const used = [...JSON.stringify(readJson("package.json")).matchAll(/"%([\w.]+)%"/g)].map(([, key]) => key);
  expect(used.filter((key) => !(key in english))).toEqual([]);
  expect(Object.keys(english).filter((key) => !used.includes(key))).toEqual([]);
});
