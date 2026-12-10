import { Settings, Translator } from "../ports/HostServices";
import { DocumentSession } from "../state/DocumentSession";
import { HistorySync } from "../state/HistorySync";
import { describeError, describeWriteError } from "./describe-error";

/** What every use case of one document works with. */
export interface EditorContext {
  session: DocumentSession;
  translator: Translator;
  settings: Settings;
  history: HistorySync;
  /** The host runs on Windows: some messages differ there. */
  windows: boolean;
}

export function describe(context: EditorContext, error: unknown): string {
  return describeError(error, context.translator);
}

export function describeWrite(context: EditorContext, error: unknown): string {
  return describeWriteError(error, context.translator, context.windows);
}
