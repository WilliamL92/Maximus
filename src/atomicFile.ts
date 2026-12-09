import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import type { FileHandle } from 'fs/promises';
import { safeRename } from './safeRename';

/**
 * Shared plumbing for "write a temporary file next to the target, then
 * atomically rename it over the target" — used by Save, Save As and
 * Replace All.
 *
 * What it guarantees, on Windows and POSIX alike:
 *  - the temporary name is unpredictable (`<file>.maximus-tmp-<ts>-<16 hex
 *    from crypto.randomBytes>`) and created with `O_EXCL`, so a file or
 *    symlink planted at that path makes the open fail instead of being
 *    followed;
 *  - a symlink is edited *through*: the bytes land in the file it points
 *    to and the link survives;
 *  - the rewritten file keeps the permission bits (and, when the process
 *    is allowed to, the owner/group) of the file it replaces, and the
 *    temporary file is never more readable than that file;
 *  - on request (`durable`, the `maximus.durableSave` setting) the data is
 *    flushed to stable storage before the rename, so a power cut leaves
 *    either the old file or the complete new one. This is not the default:
 *    it makes a save wait for the physical write of the whole file, where
 *    it otherwise ends as soon as the system has taken the bytes;
 *  - temporary files are removed on every error path, and leftovers from a
 *    crashed session are collected the next time the file is opened.
 */

const TMP_INFIX = '.maximus-tmp-';

/** Temporary files currently being written by this process. */
const liveTmp = new Set<string>();

/** A leftover younger than this may belong to a save running in another
 *  VS Code window; it is left alone and looked at again later. */
export const ORPHAN_MIN_AGE_MS = 30_000;

export interface WriteTarget {
  /** Path the bytes are written to (final-component symlink resolved). */
  path: string;
  /** Stat of the existing file, or null when the target does not exist yet. */
  stat: fs.Stats | null;
}

/** Attributes to give a temporary file so the rename changes nothing but
 *  the content. Plain data: it crosses the worker boundary as-is. */
export interface TmpAttrs {
  /** Permission bits of the replaced file, or null for a brand new file. */
  mode: number | null;
  uid: number;
  gid: number;
}

/**
 * Builds an `<orig>.maximus-tmp-<ts>-<rand>` path. The random suffix
 * (16 hex chars from `crypto.randomBytes`) makes the name unguessable so
 * a local attacker cannot pre-create a symlink on it (the open that
 * follows uses `wx`/`O_EXCL` to refuse an existing target as a
 * defense-in-depth).
 */
export function makeTmpPath(filePath: string): string {
  return filePath + TMP_INFIX + Date.now() + '-' + crypto.randomBytes(8).toString('hex');
}

/** Registry key of a path: absolute, and case-folded where the filesystem
 *  is case-insensitive, so the same file is recognised however it is spelt. */
function tmpKey(p: string): string {
  const abs = path.resolve(p);
  return process.platform === 'win32' ? abs.toLowerCase() : abs;
}

/** Marks a temporary file as in use so `cleanupOrphanTmp` never removes it. */
export function trackTmp(tmpPath: string): void { liveTmp.add(tmpKey(tmpPath)); }
export function untrackTmp(tmpPath: string): void { liveTmp.delete(tmpKey(tmpPath)); }

/**
 * Resolves where a save must write. Only the *last* path component is
 * resolved when it is a symlink (renaming over the link would replace the
 * link by a regular file and leave its target untouched). Ordinary paths
 * are returned unchanged, so nothing differs for them.
 */
export async function resolveWriteTarget(filePath: string): Promise<WriteTarget> {
  let target = filePath;
  try {
    const l = await fs.promises.lstat(filePath);
    if (l.isSymbolicLink()) target = await fs.promises.realpath(filePath);
    else return { path: filePath, stat: l };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { path: filePath, stat: null };
    throw e;
  }
  try {
    return { path: target, stat: await fs.promises.stat(target) };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { path: target, stat: null };
    throw e;
  }
}

/**
 * Fails fast — before any byte is copied — when the target cannot be
 * replaced: not a regular file, or not writable by the user. Without this
 * check a read-only file would be silently replaced on POSIX (a rename
 * only needs write access to the directory), and on Windows the failure
 * would only show up after the whole file had been rewritten.
 */
export async function assertReplaceable(target: WriteTarget): Promise<void> {
  if (!target.stat) return;
  assertRegularFile(target);
  await fs.promises.access(target.path, fs.constants.W_OK);
}

/** Refuses to write to anything but a regular file (device, pipe, folder). */
export function assertRegularFile(target: WriteTarget): void {
  if (target.stat && !target.stat.isFile()) {
    throw new Error('Not a regular file: refusing to overwrite it.');
  }
}

export function tmpAttrsFor(target: WriteTarget): TmpAttrs {
  if (!target.stat) return { mode: null, uid: -1, gid: -1 };
  return { mode: target.stat.mode & 0o7777, uid: target.stat.uid, gid: target.stat.gid };
}

/** Creation mode of the temporary file: owner-only while it is being
 *  filled when it replaces an existing file, regular default otherwise. */
export function tmpCreateMode(attrs: TmpAttrs): number {
  return attrs.mode === null ? 0o666 : 0o600;
}

/**
 * Final permission bits once ownership has been dealt with. When the
 * original group could not be restored, the group bits would apply to a
 * different group: they are narrowed to what "others" already had.
 */
function finalMode(mode: number, groupKept: boolean): number {
  if (groupKept) return mode;
  const other = mode & 0o007;
  return (mode & ~0o070 & ~0o2000) | ((mode & 0o070) & (other << 3));
}

/** Gives an open temporary file the owner/group/mode of the file it will
 *  replace. Best effort: filesystems without POSIX permissions ignore it. */
export async function applyTmpAttrs(handle: FileHandle, attrs: TmpAttrs): Promise<void> {
  if (attrs.mode === null || process.platform === 'win32') return;
  let groupKept = true;
  try {
    const st = await handle.stat();
    if (st.uid !== attrs.uid || st.gid !== attrs.gid) {
      try {
        await handle.chown(attrs.uid, attrs.gid);
      } catch {
        try {
          if (st.gid !== attrs.gid) await handle.chown(-1, attrs.gid);
        } catch {
          groupKept = false;
        }
      }
    }
  } catch { /* fstat unsupported: keep the restrictive creation mode logic below */ }
  try { await handle.chmod(finalMode(attrs.mode, groupKept)); } catch { /* */ }
}

/** Synchronous twin of `applyTmpAttrs`, for worker threads. */
export function applyTmpAttrsSync(fd: number, attrs: TmpAttrs): void {
  if (attrs.mode === null || process.platform === 'win32') return;
  let groupKept = true;
  try {
    const st = fs.fstatSync(fd);
    if (st.uid !== attrs.uid || st.gid !== attrs.gid) {
      try {
        fs.fchownSync(fd, attrs.uid, attrs.gid);
      } catch {
        try {
          if (st.gid !== attrs.gid) fs.fchownSync(fd, -1, attrs.gid);
        } catch {
          groupKept = false;
        }
      }
    }
  } catch { /* */ }
  try { fs.fchmodSync(fd, finalMode(attrs.mode, groupKept)); } catch { /* */ }
}

/**
 * Creates the temporary file for `target` (exclusive create) and returns
 * it open for writing. The file is registered as live until `commitTmp`
 * or `discardTmp`.
 */
export async function createTmp(target: WriteTarget): Promise<{ tmpPath: string; handle: FileHandle }> {
  const attrs = tmpAttrsFor(target);
  const tmpPath = makeTmpPath(target.path);
  trackTmp(tmpPath);
  let handle: FileHandle;
  try {
    // 'wx' = O_CREAT | O_EXCL: refuses to follow a pre-existing symlink/file.
    handle = await fs.promises.open(tmpPath, 'wx', tmpCreateMode(attrs));
  } catch (e) {
    untrackTmp(tmpPath);
    throw e;
  }
  try {
    await applyTmpAttrs(handle, attrs);
  } catch (e) {
    await handle.close().catch(() => undefined);
    await discardTmp(tmpPath);
    throw e;
  }
  return { tmpPath, handle };
}

/**
 * Renames a fully written and *closed* temporary file over its target. On
 * failure the temporary file is removed and the error rethrown. With
 * `durable` the rename itself is then recorded on stable storage, where
 * the platform allows it.
 */
export async function commitTmp(tmpPath: string, targetPath: string, durable: boolean = false): Promise<void> {
  try {
    await safeRename(tmpPath, targetPath);
  } catch (e) {
    await discardTmp(tmpPath);
    throw e;
  }
  untrackTmp(tmpPath);
  if (durable) await syncDirectory(path.dirname(targetPath));
}

/** Removes a temporary file (error paths, aborts). Never throws. */
export async function discardTmp(tmpPath: string): Promise<void> {
  try { await fs.promises.unlink(tmpPath); } catch { /* already gone */ }
  untrackTmp(tmpPath);
}

/**
 * fsync of the containing directory so the rename survives a power cut.
 * Windows cannot open a directory for this (and NTFS journals the rename
 * itself); elsewhere it is best effort — some network filesystems refuse.
 */
async function syncDirectory(dir: string): Promise<void> {
  if (process.platform === 'win32') return;
  let dh: FileHandle | undefined;
  try {
    dh = await fs.promises.open(dir, 'r');
    await dh.sync();
  } catch { /* best effort */ }
  finally {
    if (dh) await dh.close().catch(() => undefined);
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Removes temporary files left next to `filePath` by a save that never
 * finished (crash, power cut, killed extension host).
 *
 * Deliberately conservative:
 *  - only names matching exactly the pattern we generate are considered —
 *    never a user file that merely starts with the same prefix;
 *  - files being written by this process are skipped;
 *  - files modified less than `ORPHAN_MIN_AGE_MS` ago are skipped too: they
 *    may belong to a save running in another window. The number of such
 *    files is returned so the caller can look again later.
 */
export async function cleanupOrphanTmp(filePath: string, now: number = Date.now()): Promise<number> {
  let deferred = 0;
  try {
    const dir = path.dirname(filePath);
    const re = new RegExp('^' + escapeRegExp(path.basename(filePath) + TMP_INFIX) + '\\d{10,17}-[0-9a-f]{16}$');
    const entries = await fs.promises.readdir(dir);
    for (const name of entries) {
      if (!re.test(name)) continue;
      const full = path.join(dir, name);
      if (liveTmp.has(tmpKey(full))) continue;
      try {
        const st = await fs.promises.lstat(full);
        if (!st.isFile()) continue;
        if (now - st.mtimeMs < ORPHAN_MIN_AGE_MS) { deferred++; continue; }
        await fs.promises.unlink(full);
      } catch { /* raced with someone else: fine */ }
    }
  } catch { /* directory not listable: nothing to clean */ }
  return deferred;
}
