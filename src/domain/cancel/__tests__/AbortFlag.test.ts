import { describe, expect, it } from "vitest";
import { AbortError, AbortFlag, isAbortError } from "../AbortFlag";

describe("AbortFlag", () => {
  it("tells every listener once, even when one throws", () => {
    const flag = new AbortFlag();
    const heard: string[] = [];
    flag.onAbort(() => {
      throw new Error("broken listener");
    });
    flag.onAbort(() => heard.push("second"));
    flag.abort();
    flag.abort();
    expect(flag.aborted).toBe(true);
    expect(heard).toEqual(["second"]);
  });

  it("calls a late listener at once and stops calling an unsubscribed one", () => {
    const flag = new AbortFlag();
    const heard: string[] = [];
    const stop = flag.onAbort(() => heard.push("gone"));
    stop();
    flag.abort();
    flag.onAbort(() => heard.push("late"))();
    expect(heard).toEqual(["late"]);
  });

  it("recognises the error of an aborted operation", () => {
    const error = new AbortError();
    expect([error.name, error.code, error.message]).toEqual(["AbortError", "ABORT_ERR", "Operation aborted"]);
    expect([isAbortError(error), isAbortError({ code: "ABORT_ERR" }), isAbortError(new Error("x")), isAbortError(null)]).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});
