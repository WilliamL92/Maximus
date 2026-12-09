import { HostEvent } from "../../protocol/HostEvent";

export interface WebviewChannel {
  post(event: HostEvent): void;
}
