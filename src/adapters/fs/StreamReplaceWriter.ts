import { createWriteStream } from "node:fs";
import { stat, unlink } from "node:fs/promises";
import { ReplaceResult, ReplaceWriter } from "../../application/ports/DocumentWriters";
import { buildMatcher } from "../../domain/search/matcher";
import { replaceLine, replacementTemplate } from "../../domain/search/replace-line";
import { ReplaceQuery } from "../../protocol/WebviewRequest";
import { pipeLines } from "./line-stream";
import { safeRename } from "./safe-rename";
import { tempPathFor } from "./temp-path";

const progressStepBytes = 1 << 20;
// Deep enough for reading to overlap writing; 'drain' still bounds it.
const writeBufferBytes = 1 << 24;

/** Replace All, streaming: every line goes through the matcher into a
 *  temporary file, renamed over the original at the end. Memory: the
 *  longest line, never the file. */
export class StreamReplaceWriter implements ReplaceWriter {
  async replaceAll(
    filePath: string,
    query: ReplaceQuery,
    onProgress: (done: number, total: number, replacements: number) => void,
    beforeRename: () => Promise<void>,
  ): Promise<ReplaceResult> {
    const matcher = buildMatcher(query);
    if (!matcher) return { replacements: 0 };
    const template = replacementTemplate(query.replacement, query.isRegex);
    const { size: totalBytes } = await stat(filePath);
    const temp = tempPathFor(filePath);
    const output = createWriteStream(temp, { flags: "wx", highWaterMark: writeBufferBytes });
    let replacements = 0;
    let bytesDone = 0;
    let lastReport = 0;
    try {
      await pipeLines(filePath, output, {
        line: (text) => {
          const replaced = replaceLine(text, matcher, template);
          replacements += replaced.count;
          output.write(`${replaced.text}\n`);
        },
        chunkDone: (bytes) => {
          bytesDone += bytes;
          if (bytesDone - lastReport <= progressStepBytes) return;
          lastReport = bytesDone;
          onProgress(bytesDone, totalBytes, replacements);
        },
      });
      onProgress(totalBytes, totalBytes, replacements);
      await beforeRename();
      await safeRename(temp, filePath);
      return { replacements };
    } catch (error) {
      await unlink(temp).catch(() => undefined);
      throw error;
    }
  }
}
