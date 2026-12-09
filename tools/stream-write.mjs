import fs from "node:fs";

/** Streams chunks to `filePath` until `targetBytes`, honouring backpressure so
 *  memory stays flat whatever the size. `nextChunk(state)` returns the next
 *  string, or null to stop early. */
export function streamWrite(filePath, targetBytes, nextChunk) {
  return new Promise((resolve, reject) => {
    const stream = fs.createWriteStream(filePath);
    const state = { written: 0, line: 0, target: targetBytes };
    stream.on("error", reject);
    const pump = () => {
      while (state.written < targetBytes) {
        const chunk = nextChunk(state);
        if (chunk == null) break;
        state.written += Buffer.byteLength(chunk, "utf8");
        if (!stream.write(chunk)) {
          stream.once("drain", pump);
          return;
        }
      }
      stream.end(() => resolve(state));
    };
    pump();
  });
}
