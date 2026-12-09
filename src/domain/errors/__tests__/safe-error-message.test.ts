import { describe, expect, it } from "vitest";
import { safeErrorMessage } from "../safe-error-message";

describe("safeErrorMessage", () => {
  it("keeps the first line of an error's message", () => {
    expect(safeErrorMessage(new Error("EPERM: denied\n    at stack frame"))).toBe("EPERM: denied");
  });

  it("caps a long message", () => {
    expect(safeErrorMessage(new Error("x".repeat(600)))).toBe(`${"x".repeat(500)}…`);
  });

  it("describes values that are not errors", () => {
    expect(safeErrorMessage("plain text")).toBe("plain text");
    expect(safeErrorMessage(42)).toBe("42");
    expect(safeErrorMessage(undefined)).toBe("Unknown error");
    expect(safeErrorMessage({ message: "from an object" })).toBe("from an object");
  });
});
