import { createReadStream } from "node:fs";
import { Writable } from "node:stream";

export interface LineVisitor {
  line(text: string): void;
  /** After the lines of each chunk read, with the chunk's size in bytes. */
  chunkDone?(bytes: number): void;
  /** After the last line, before the output ends. */
  end?(): void;
}

/** Streams `source` as UTF-8 lines (line feeds removed, and the carriage
 *  return before one) to `visitor`, which writes to `output`. Reading
 *  pauses whenever `output` asks to drain, so memory stays bounded for any
 *  size. Settles once the output is flushed and the source closed. */
export function pipeLines(source: string, output: Writable, visitor: LineVisitor): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const input = createReadStream(source, { encoding: "utf8", highWaterMark: 1 << 20 });
    let pending = "";
    let waiting = 2;
    const settle = () => {
      if (--waiting === 0) resolve();
    };
    const fail = (error: unknown) => {
      input.destroy();
      reject(error);
    };
    input.on("error", fail);
    output.on("error", fail);
    output.on("finish", settle);
    input.on("close", settle);
    input.on("data", (chunk) => {
      const text = String(chunk);
      pending += text;
      let start = 0;
      for (let feed = pending.indexOf("\n"); feed !== -1; feed = pending.indexOf("\n", start)) {
        const raw = pending.slice(start, feed);
        visitor.line(raw.endsWith("\r") ? raw.slice(0, -1) : raw);
        start = feed + 1;
      }
      pending = pending.slice(start);
      visitor.chunkDone?.(Buffer.byteLength(text, "utf8"));
      if (output.writableNeedDrain) {
        input.pause();
        output.once("drain", () => input.resume());
      }
    });
    input.on("end", () => {
      if (pending.length > 0) visitor.line(pending);
      visitor.end?.();
      output.end();
    });
  });
}
