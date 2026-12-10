import { randomBytes } from "node:crypto";
import { resolve } from "node:path";

/** Lets the next open find and delete what an interrupted save left. */
const tempMarker = ".maximus-tmp-";

/** Opened with 'wx' (O_EXCL): an unguessable name that cannot be a
 *  pre-placed file or link. */
export function tempPathFor(filePath: string): string {
  return `${filePath}${tempMarker}${Date.now()}-${randomBytes(8).toString("hex")}`;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Never a user file that merely starts the same way. */
export function tempNamePattern(baseName: string): RegExp {
  return new RegExp(`^${escapeRegExp(baseName + tempMarker)}\\d{10,17}-[0-9a-f]{16}$`);
}

/** The temporary files this process is writing: never swept. Keyed by the
 *  absolute path, case folded where the file system ignores case. */
const live = new Set<string>();

function liveKey(path: string): string {
  const absolute = resolve(path);
  return process.platform === "win32" ? absolute.toLowerCase() : absolute;
}

export function trackTemp(path: string): void {
  live.add(liveKey(path));
}

export function untrackTemp(path: string): void {
  live.delete(liveKey(path));
}

export function isLiveTemp(path: string): boolean {
  return live.has(liveKey(path));
}
