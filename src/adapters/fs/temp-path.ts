import { randomBytes } from "node:crypto";

/** The suffix every temporary file starts with, so an interrupted save
 *  leaves files the next open can find and delete. */
export const tempMarker = ".maximus-tmp-";

/** Opened with 'wx' (O_EXCL): an unguessable name that cannot be a
 *  pre-placed file or link. */
export function tempPathFor(filePath: string): string {
  return `${filePath}${tempMarker}${Date.now()}-${randomBytes(8).toString("hex")}`;
}
