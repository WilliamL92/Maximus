import { createWriteStream } from "node:fs";
import { unlink } from "node:fs/promises";
import { CopyWriter } from "../../application/ports/DocumentWriters";
import { EditOverlay } from "../../domain/overlay/EditOverlay";
import { pipeLines } from "./line-stream";
import { safeRename } from "./safe-rename";
import { tempPathFor } from "./temp-path";

// Deep enough for reading to overlap writing; 'drain' still bounds it.
const writeBufferBytes = 1 << 24;

/** Save As: the file streamed line by line with the edits applied into a
 *  temporary file next to the destination, renamed over it at the end. */
export class StreamCopyWriter implements CopyWriter {
  async copyWithEdits(source: string, destination: string, overlay: EditOverlay): Promise<void> {
    const temp = tempPathFor(destination);
    const output = createWriteStream(temp, { flags: "wx", highWaterMark: writeBufferBytes });
    let line = 0;
    const write = (lines: string[]) => {
      for (const text of lines) output.write(`${text}\n`);
    };
    try {
      await pipeLines(source, output, {
        line: (text) => write(overlay.applyToRange(line++, [text])),
        end: () => write(overlay.insertionsFrom(line)),
      });
      await safeRename(temp, destination);
    } catch (error) {
      await unlink(temp).catch(() => undefined);
      throw error;
    }
  }
}
