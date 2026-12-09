import * as fs from 'fs';

/**
 * Atomically rename `tmp` to `dest`, retrying on transient errors.
 *
 * Windows refuses to replace a file while *any* handle is open on it,
 * failing with EPERM / EACCES / EBUSY. Our own handles are closed before we
 * get here; what remains are other processes holding the destination for a
 * short while — antivirus scanners, the Windows Search indexer,
 * OneDrive/Dropbox sync, file watchers. Those locks usually clear within a
 * few hundred milliseconds, sometimes a few seconds right after a large
 * write (the scanner is reading what we just produced), hence the backoff.
 *
 * On POSIX systems EPERM / EACCES are genuine permission errors: retrying
 * would only delay the error message, so they fail at once. EBUSY (mount
 * points, some network and FUSE filesystems) is retried everywhere.
 */
const WINDOWS_DELAYS_MS = [25, 50, 100, 200, 400, 800, 1500, 2000, 2500, 2500];
const POSIX_BUSY_DELAYS_MS = [50, 100, 200, 400, 800, 1500];

export async function safeRename(
  tmp: string,
  dest: string,
  platform: NodeJS.Platform = process.platform
): Promise<void> {
  const isWindows = platform === 'win32';
  const delays = isWindows ? WINDOWS_DELAYS_MS : POSIX_BUSY_DELAYS_MS;
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.promises.rename(tmp, dest);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      const transient = code === 'EBUSY' || (isWindows && (code === 'EPERM' || code === 'EACCES'));
      if (!transient || attempt >= delays.length) throw e;
      await new Promise<void>((r) => setTimeout(r, delays[attempt]));
    }
  }
}
