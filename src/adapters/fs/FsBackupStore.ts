import { unlink, writeFile } from "node:fs/promises";
import { BackupStore } from "../../application/ports/HostServices";

export class FsBackupStore implements BackupStore {
  write(destination: string, content: string): Promise<void> {
    return writeFile(destination, content, "utf8");
  }

  async remove(destination: string): Promise<void> {
    await unlink(destination).catch(() => undefined);
  }
}
