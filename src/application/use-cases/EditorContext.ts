import { Settings, Translator } from "../ports/HostServices";
import { DocumentSession } from "../state/DocumentSession";

/** What every use case of one document works with. */
export interface EditorContext {
  session: DocumentSession;
  translator: Translator;
  settings: Settings;
}
