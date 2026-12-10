import { HostEvent } from "../../protocol/HostEvent";
import { WebviewRequest } from "../../protocol/WebviewRequest";
import { HostPort } from "../application/ports/HostPort";

interface VsCodeApi {
  postMessage(message: WebviewRequest): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

/** The channel to the extension host; VS Code hands it out once per page. */
export class VsCodeHost implements HostPort {
  private readonly api = acquireVsCodeApi();

  post(request: WebviewRequest): void {
    this.api.postMessage(request);
  }

  /** Anything without a type is no message of the host's. */
  listen(receive: (event: HostEvent) => void): void {
    window.addEventListener("message", (message: MessageEvent<unknown>) => {
      const data = message.data;
      if (typeof data === "object" && data !== null && typeof (data as { type?: unknown }).type === "string") receive(data as HostEvent);
    });
  }
}
