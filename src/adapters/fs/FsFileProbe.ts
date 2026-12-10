import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { FileIdentity, FileProbe, FileStat } from "../../application/ports/FileProbe";
import { sampleDigest } from "./sample-digest";
import { resolveWriteTarget } from "./write-target";

export class FsFileProbe implements FileProbe {
  constructor(private readonly platform: NodeJS.Platform = process.platform) {}

  async stat(filePath: string): Promise<FileStat> {
    const { size, mtimeMs } = await stat(filePath);
    return { size, mtimeMs };
  }

  async identify(filePath: string, extent: number): Promise<FileIdentity | undefined> {
    try {
      const { size, mtimeMs } = await stat(filePath);
      const covered = Math.min(extent, size);
      return { size, mtimeMs, extent: covered, digest: await sampleDigest(filePath, covered) };
    } catch {
      return undefined;
    }
  }

  /** The digest is computed only when size or time moved: the usual case
   *  costs one stat, none when the caller passes a fresh one. */
  async stillDescribes(filePath: string, identity: FileIdentity, known?: FileStat): Promise<boolean> {
    const now = known ?? (await this.stat(filePath));
    if (now.size < identity.extent) return false;
    if (now.size === identity.size && now.mtimeMs === identity.mtimeMs) return true;
    return (await sampleDigest(filePath, identity.extent)) === identity.digest;
  }

  async isSameFile(first: string, second: string): Promise<boolean> {
    try {
      const [a, b] = await Promise.all([resolveWriteTarget(first), resolveWriteTarget(second)]);
      const pathA = resolve(a.path);
      const pathB = resolve(b.path);
      if (this.platform === "win32" ? pathA.toLowerCase() === pathB.toLowerCase() : pathA === pathB) return true;
      if (!a.stat || !b.stat) return false;
      // Hard links, or two spellings of one path.
      return a.stat.ino !== 0 && a.stat.ino === b.stat.ino && a.stat.dev === b.stat.dev;
    } catch {
      return false;
    }
  }
}
