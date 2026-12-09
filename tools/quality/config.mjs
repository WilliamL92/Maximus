const vscodeApi = [/^vscode$/];
const nodeBuiltins = [
  /^node:/,
  /^(?:fs|path|os|crypto|worker_threads|child_process|readline|stream|events|url|util|buffer|net|http|https|zlib|perf_hooks|process|assert|timers)(?:\/|$)/,
];
const highlighter = [/^highlight\.js/];
const pure = [...vscodeApi, ...nodeBuiltins, ...highlighter];

export default {
  repoName: "Maximus",
  repoRules: [
    "Code, identifiers and commit messages in English, even when the chat is in French.",
    "Never bypass git hooks (--no-verify, --no-gpg-sign) unless asked.",
    "Never run `vsce publish` and never push to master to try something: every push to master publishes to the Marketplace. The Definition of done is the verification.",
    "Performance is the product: no O(file size) work on the extension host's main thread, no whole-file buffer in RAM, typed arrays across workers (performance skill).",
    "User-visible change: one short non-technical bullet under [Unreleased] in CHANGELOG.md; none for internal work.",
    "No manual version bump — CI bumps the patch on every push to master.",
    "Every webview message is validated at the host boundary; errors reach the webview through safeErrorMessage only (security skill).",
  ],
  changelog: {
    userVisible: [/^src\//, /^package\.json$/],
    reminder: [
      "Reminder — committing without CHANGELOG.md staged.",
      "If this commit changes something the user can SEE or DO, add a bullet under `## [Unreleased]`:",
      "  - for a non-technical reader: no file, library or internal names, no jargon;",
      "  - one or two short sentences starting with a verb (Add / Fix / Improve / Remove);",
      "  - examples in `.claude/skills/release-flow/SKILL.md`.",
      "A pure refactor, test, docs, CI or tooling commit needs no bullet — ignore this reminder.",
    ],
  },
  fullCheck: "npm run check",
  maxLines: 150,
  maxCommentRatio: 0.2,
  commentRatioMinLines: 25,
  languages: {
    ts: /\.(?:ts|tsx|mts|cts)$/,
    js: /\.(?:js|jsx|mjs|cjs)$/,
    css: /\.css$/,
  },
  generated: [/\.d\.ts$/, /^media\//],
  ignored: [],
  tests: [/(?:^|\/)__tests__\//, /\.test\.tsx?$/, /^src\/test\//],
  fileNames: {
    ts: {
      pattern: /^(?:[A-Z][A-Za-z0-9]*|use[A-Z][A-Za-z0-9]*|[a-z0-9]+(?:-[a-z0-9]+)*)$/,
      rule: "PascalCase for a class/type module, useCamelCase for a hook, kebab-case otherwise",
    },
    js: { pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/, rule: "kebab-case" },
    css: { pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/, rule: "kebab-case" },
  },
  aliases: {},
  layers: [
    { name: "protocol", paths: ["src/protocol/"], may: [], forbid: pure },
    { name: "domain", paths: ["src/domain/"], may: ["protocol"], forbid: pure },
    { name: "application", paths: ["src/application/"], may: ["domain", "protocol"], forbid: pure },
    { name: "adapters", paths: ["src/adapters/"], may: ["domain", "application", "protocol"], forbid: highlighter },
    { name: "composition", paths: ["src/extension.ts", "src/composition/"], may: ["*"], forbid: highlighter },
    { name: "webview-domain", paths: ["src/webview/domain/"], may: ["protocol"], forbid: pure },
    {
      name: "webview-application",
      paths: ["src/webview/application/"],
      may: ["webview-domain", "protocol"],
      forbid: pure,
    },
    {
      name: "webview-adapters",
      paths: ["src/webview/adapters/"],
      may: ["webview-domain", "webview-application", "protocol"],
      forbid: [...vscodeApi, ...nodeBuiltins],
    },
    {
      name: "webview-ui",
      paths: ["src/webview/ui/"],
      may: ["webview-domain", "webview-application", "protocol"],
      forbid: pure,
    },
    {
      name: "webview-composition",
      paths: ["src/webview/main.ts"],
      may: ["webview-domain", "webview-application", "webview-adapters", "webview-ui", "protocol"],
      forbid: [...vscodeApi, ...nodeBuiltins],
    },
  ],
  unlayered: [/^tools\//, /^[^/]+$/, /^src\/test\//],
  protectedPaths: [
    { pattern: /(?:^|\/)\.env(?:\.(?!example$)[\w.]+)?$/, reason: "local environment files hold machine-only values" },
  ],
  projectRules: [],
};
