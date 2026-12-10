import { describe, expect, it } from "vitest";
import { MaximusError, MaximusErrorCode, PartialLineError, StaleRangeError } from "../../../domain/errors/MaximusError";
import { InvalidRegexError } from "../../../domain/search/matcher";
import { translator } from "../../__tests__/fakes";
import { describeError, describeWriteError } from "../describe-error";

const errno = (code: string) => Object.assign(new Error(`${code}: raw system text, rename '/a' -> '/b'`), { code });

describe("describeError", () => {
  it("translates our errors and trims the system's", () => {
    expect(describeError(new InvalidRegexError("bad group"), translator)).toBe("Invalid regex: bad group");
    expect(describeError(new StaleRangeError(), translator)).toBe("The lines changed since this edit was made.");
    expect(describeError(new PartialLineError("x"), translator)).toMatch(/^This line is too long/);
    expect(describeError(new Error("EBUSY: locked\n  at x"), translator)).toBe("EBUSY: locked");
    expect(describeError(undefined, translator)).toBe("Unknown error");
  });

  it("has a text for every code of ours", () => {
    const codes: MaximusErrorCode[] = [
      "changedOnDisk",
      "truncatedOnDisk",
      "incompleteWrite",
      "changedWhileSaving",
      "notRegularFile",
      "writeFailed",
      "regexLineTooLong",
      "fileGone",
    ];
    const texts = codes.map((code) => describeError(new MaximusError(code, "english"), translator));
    expect(new Set(texts).size).toBe(codes.length);
    expect(texts.every((text) => text.length > 0 && text !== "english")).toBe(true);
  });
});

describe("describeWriteError", () => {
  it("says what a failed write usually means", () => {
    expect(describeWriteError(errno("EACCES"), translator, false)).toBe("Permission denied: the file or its folder is read-only (EACCES).");
    expect(describeWriteError(errno("EROFS"), translator, false)).toBe("The file is on a read-only file system (EROFS).");
    expect(describeWriteError(errno("EDQUOT"), translator, false)).toBe(
      "Not enough free disk space to write the file (EDQUOT). The original file is unchanged.",
    );
    expect(describeWriteError(errno("ENOENT"), translator, false)).toBe("The file or its folder no longer exists (ENOENT).");
  });

  it("points at another program on Windows", () => {
    expect(describeWriteError(errno("EPERM"), translator, true)).toBe(
      "The file is in use by another program or is read-only, so it could not be replaced (EPERM). Close the other program and save again.",
    );
    expect(describeWriteError(errno("EPERM"), translator, false)).toBe("The file could not be replaced: operation not permitted (EPERM).");
  });

  it("falls back to the general description", () => {
    expect(describeWriteError(errno("EIO"), translator, false)).toBe("EIO: raw system text, rename '/a' -> '/b'");
    expect(describeWriteError(null, translator, false)).toBe("Unknown error");
  });
});
