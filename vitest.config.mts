import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      // The 80/20 gate covers domain + application only (ADR 0004); adapters
      // and the webview's DOM layer get contract and golden tests instead.
      include: [
        "src/domain/**/*.ts",
        "src/application/**/*.ts",
        "src/webview/domain/**/*.ts",
        "src/webview/application/**/*.ts",
      ],
      // Ports declare interfaces, they never run.
      exclude: ["**/__tests__/**", "**/*.test.ts", "src/application/ports/**"],
      reporter: ["text", "html"],
      // Branches sit lower by nature (defensive guards on unreachable
      // inputs): gated at 70 so real logic regressions still fail.
      thresholds: { statements: 80, functions: 80, lines: 80, branches: 70 },
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          exclude: [...configDefaults.exclude],
          environment: "node",
        },
      },
    ],
  },
});
