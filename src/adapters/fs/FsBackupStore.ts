import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { BackupStore } from "../../application/ports/HostServices";

export class FsBackupStore implements BackupStore {
  constructor(private readonly pathOf: (backupId: string) => string) {}

  /** The folder VS Code suggests may not exist yet. */
  async write(destination: string, content: string): Promise<void> {
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, content, "utf8");
  }

  async remove(destination: string): Promise<void> {
    await unlink(destination).catch(() => undefined);
  }

  async read(backupId: string): Promise<string | undefined> {
    try {
      return await readFile(this.pathOf(backupId), "utf8");
    } catch {
      return undefined;
    }
  }
}
