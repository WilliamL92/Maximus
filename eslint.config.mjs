import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

const htmlInjection = "Rendered text is escaped; raw HTML is an injection path (security skill)";

export default tseslint.config(
  { ignores: ["out", "media", "node_modules", "coverage", "samples"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["src/**/*.ts"],
    languageOptions: { ecmaVersion: 2022 },
    rules: {
      "no-var": "error",
      "prefer-const": "error",
      eqeqeq: ["error", "always", { null: "ignore" }],
      "no-console": ["error", { allow: ["warn", "error"] }],

      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-script-url": "error",
      "no-restricted-syntax": [
        "error",
        { selector: "AssignmentExpression[left.property.name=/^(?:innerHTML|outerHTML)$/]", message: htmlInjection },
        { selector: "CallExpression[callee.property.name='insertAdjacentHTML']", message: htmlInjection },
        { selector: "CallExpression[callee.object.name='document'][callee.property.name=/^writeln?$/]", message: htmlInjection },
      ],

      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/ban-ts-comment": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          destructuredArrayIgnorePattern: "^_",
        },
      ],
      "@typescript-eslint/naming-convention": [
        "error",
        { selector: "default", format: ["camelCase"], leadingUnderscore: "allow" },
        {
          selector: ["function", "variable", "parameter"],
          format: ["camelCase", "PascalCase"],
          leadingUnderscore: "allow",
          custom: { regex: "^[A-Z][A-Z0-9]+$", match: false },
        },
        { selector: "typeLike", format: ["PascalCase"] },
        { selector: "enumMember", format: ["PascalCase"] },
        {
          selector: ["objectLiteralProperty", "typeProperty", "objectLiteralMethod", "typeMethod", "import"],
          format: null,
        },
        { selector: ["variable", "parameter"], modifiers: ["destructured"], format: null },
      ],

      "max-lines": ["error", { max: 150, skipBlankLines: false, skipComments: false }],
      complexity: ["error", 15],
      "max-depth": ["error", 4],
      "max-params": ["error", 4],
    },
  },
  {
    files: ["src/**/*.ts"],
    ignores: ["src/webview/**"],
    languageOptions: { globals: { ...globals.node, ...globals.es2021 } },
  },
  {
    files: ["src/webview/**/*.ts"],
    languageOptions: { globals: { ...globals.browser, ...globals.es2021 } },
  },
);
