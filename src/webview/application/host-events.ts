import { HostEvent } from "../../protocol/HostEvent";

export type HostEventOf<Type extends HostEvent["type"]> = Extract<HostEvent, { type: Type }>;

export type HostEventHandlers = { readonly [Type in HostEvent["type"]]: (event: HostEventOf<Type>) => void };

/** Hands an event to its handler; a type the webview does not know is ignored. */
export function routeHostEvent(handlers: HostEventHandlers, event: HostEvent): void {
  if (!Object.prototype.hasOwnProperty.call(handlers, event.type)) return;
  // A mapped type cannot tie the handler to the event's own type.
  const handle = handlers[event.type] as (event: HostEvent) => void;
  handle(event);
}
