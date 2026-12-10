/** The errors of ours a user may read: the host translates each by its
 *  code (describeError); `message` is the English text, for logs. */
export type MaximusErrorCode =
  | "staleRange"
  | "partialLine"
  | "changedOnDisk"
  | "truncatedOnDisk"
  | "incompleteWrite"
  | "changedWhileSaving"
  | "notRegularFile"
  | "writeFailed"
  | "regexLineTooLong"
  | "fileGone";

export class MaximusError extends Error {
  constructor(
    readonly maximusCode: MaximusErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "MaximusError";
  }
}

/** The lines at the ends of an edit no longer hold what the webview saw:
 *  nothing was changed. */
export class StaleRangeError extends MaximusError {
  constructor() {
    super("staleRange", "The lines changed since this edit was made.");
  }
}

/** A line too long to be shown whole cannot be edited, what is not loaded
 *  would be lost; it can only be replaced or deleted whole. `shown` is the
 *  part that is displayed. */
export class PartialLineError extends MaximusError {
  constructor(readonly shown: string) {
    super("partialLine", "This line is too long to be edited here (it is displayed truncated). It was left unchanged.");
  }
}
