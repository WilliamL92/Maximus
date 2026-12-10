const ignore = (): void => undefined;

/** Everything that changes a document (edits, undo, redo, save, revert,
 *  Replace All) runs here, one task at a time, in the order asked: a key
 *  typed during a save is applied right after it, on top of the saved
 *  file, instead of being wiped with the edits the save just wrote. */
export class TaskQueue {
  private tail: Promise<void> = Promise.resolve();
  /** Settles once every edit queued so far is applied: line reads wait for
   *  it, so they never return a state older than what the webview shows. */
  editsApplied: Promise<void> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task);
    this.tail = result.then(ignore, ignore);
    return result;
  }

  runEdit<T>(task: () => Promise<T>): Promise<T> {
    const result = this.run(task);
    this.editsApplied = result.then(ignore, ignore);
    return result;
  }
}
