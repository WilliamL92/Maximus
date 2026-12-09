import { EditorContext } from "./EditorContext";

export class LineLoader {
  constructor(private readonly context: EditorContext) {}

  readonly request = (start: number, end: number): void => {
    const { state, host } = this.context;
    const requestId = state.ids.next();
    state.lines.markRequested(start, end);
    host.post({ type: "requestLines", start, end, requestId });
  };
}
