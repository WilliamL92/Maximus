import { describe, expect, it } from "vitest";
import { detectLanguage, extensionOf } from "../detect-language";

describe("detectLanguage", () => {
  it("maps extensions, whatever their case", () => {
    expect(detectLanguage("data.JSON")).toBe("json");
    expect(detectLanguage("app.ts")).toBe("typescript");
    expect(detectLanguage("notes.unknown")).toBe("plaintext");
  });

  it("recognises files known by name", () => {
    expect(detectLanguage("Dockerfile")).toBe("dockerfile");
    expect(detectLanguage("api.dockerfile")).toBe("dockerfile");
    expect(detectLanguage("GNUmakefile")).toBe("makefile");
    expect(detectLanguage("CMakeLists.txt")).toBe("cmake");
  });
});

describe("extensionOf", () => {
  it("behaves like path.extname on a file name", () => {
    expect(extensionOf("a.tar.gz")).toBe(".gz");
    expect(extensionOf(".bashrc")).toBe("");
    expect(extensionOf("..")).toBe("");
    expect(extensionOf("README")).toBe("");
  });
});
