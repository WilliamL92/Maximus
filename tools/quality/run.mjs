import config from "./config.mjs";
import { languageOf, readSource } from "./lib/files.mjs";
import { checkArchitecture } from "./rules/architecture.mjs";
import { checkComments } from "./rules/comments.mjs";
import { checkFileName } from "./rules/names.mjs";
import { checkSize } from "./rules/size.mjs";

const fileRules = {
  size: (file, text) => checkSize(file, text),
  comments: (file, text, language) => checkComments(file, text, language),
  names: (file, _text, language) => checkFileName(file, language),
  architecture: (file, text, language) => checkArchitecture(file, text, language),
};

export function checkFiles(files) {
  return files.flatMap((file) => {
    const language = languageOf(file);
    const text = readSource(file);
    return Object.entries(fileRules).flatMap(([rule, run]) =>
      run(file, text, language).map((message) => ({ rule, message })),
    );
  });
}

export async function checkProject() {
  const results = await Promise.all(
    (config.projectRules ?? []).map(async (name) => (await import(`./rules/${name}.mjs`)).default()),
  );
  return results.flat();
}

export function formatViolations(violations) {
  const byRule = Object.groupBy(violations, (violation) => violation.rule);
  return Object.entries(byRule)
    .map(([rule, items]) => [`✖ ${rule} (${items.length})`, ...items.map((item) => `  ${item.message}`)].join("\n"))
    .join("\n\n");
}
