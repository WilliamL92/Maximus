import { describe, expect, it } from "vitest";
import { shortcutOf } from "../shortcuts";

describe("shortcutOf", () => {
  it("reads Ctrl shortcuts as VS Code does", () => {
    expect(shortcutOf("f", true, false)).toBe("find");
    expect(shortcutOf("F", true, true)).toBe("findReplace");
    expect(shortcutOf("h", true, false)).toBe("findReplace");
    expect(shortcutOf("H", true, true)).toBe("findReplace");
    expect(shortcutOf("G", true, true)).toBe("goto");
    expect(shortcutOf("s", true, false)).toBe("save");
    expect(shortcutOf("A", true, false)).toBe("selectAll");
  });

  it("ignores keys without Ctrl and others", () => {
    expect(shortcutOf("f", false, false)).toBeNull();
    expect(shortcutOf("S", true, true)).toBeNull();
    expect(shortcutOf("z", true, false)).toBeNull();
  });
});
