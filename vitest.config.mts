import { playwright } from "@vitest/browser-playwright";
import { configDefaults, defineConfig } from "vitest/config";

const layoutTests = "src/**/*.layout.test.ts";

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
          exclude: [...configDefaults.exclude, layoutTests],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          // The editor's bars in every language, in a real Chromium, in the
          // smallest editor VS Code lays out (ADR 0013).
          name: "layout",
          include: [layoutTests],
          setupFiles: ["src/test/layout/setup.ts"],
          browser: {
            enabled: true,
            // Scrollbars shown, as VS Code shows them: they take room, and a
            // press on one reaches the page.
            provider: playwright({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } }),
            headless: true,
            screenshotFailures: false,
            viewport: { width: 640, height: 360 },
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
});
