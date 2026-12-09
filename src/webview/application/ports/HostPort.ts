import { WebviewRequest } from "../../../protocol/WebviewRequest";

export interface HostPort {
  post(request: WebviewRequest): void;
}
