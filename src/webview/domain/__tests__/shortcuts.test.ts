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
    expect(shortcutOf("d", true, false)).toBe("addNextMatch");
    expect(shortcutOf("D", true, false)).toBe("addNextMatch");
    expect(shortcutOf("l", true, false)).toBe("selectLine");
    expect(shortcutOf("L", true, false)).toBe("selectLine");
  });

  it("leaves Ctrl+Shift+D and Ctrl+Shift+L to VS Code, whatever the letter's case", () => {
    expect(shortcutOf("D", true, true)).toBeNull();
    expect(shortcutOf("d", true, true)).toBeNull();
    expect(shortcutOf("L", true, true)).toBeNull();
    expect(shortcutOf("l", true, true)).toBeNull();
  });

  it("ignores keys without Ctrl and others", () => {
    expect(shortcutOf("f", false, false)).toBeNull();
    expect(shortcutOf("S", true, true)).toBeNull();
    expect(shortcutOf("z", true, false)).toBeNull();
  });
});
