import { EditorContext } from "./EditorContext";

export class LineLoader {
  constructor(private readonly context: EditorContext) {}

  readonly request = (start: number, end: number): void => {
    const { state, host } = this.context;
    const requestId = state.ids.next();
    state.lines.request(requestId, { start, end, epoch: state.sync.epoch });
    host.post({ type: "requestLines", start, end, requestId });
  };
}
