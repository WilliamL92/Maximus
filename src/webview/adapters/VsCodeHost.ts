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

  listen(receive: (event: HostEvent) => void): void {
    window.addEventListener("message", (message: MessageEvent<HostEvent>) => receive(message.data));
  }
}
