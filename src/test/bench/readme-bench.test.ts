import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The README's performance table names the code it measured (ADR 0017). */
describe("the README's performance table", () => {
  it("was measured on the code as it is", () => {
    const readme = readFileSync("README.md", "utf8");
    const measured = /<!-- readme-bench since \S+, hot path: ([0-9a-f]{16}) -->/.exec(readme)?.[1];
    const current = execFileSync(process.execPath, ["tools/bench/hot-path.mjs"], { encoding: "utf8" }).trim();
    const advice = "The code the README's performance table measures has changed: run `npm run bench:readme` and commit the new table (performance skill, README bench).";
    expect(measured, advice).toBe(current);
  });
});
