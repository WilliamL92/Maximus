---
applyTo: "src/{searchWorker,indexWorker,replaceWorker}.ts"
description: "Rules specific to worker_threads (CPU-bound, isolated)"
---

# Workers (CPU-bound)

## Context
Code that runs in a `worker_threads`. Isolated from main: no access to
`vscode.*`, no DOM, no `console.log` (will be silent). Communication
exclusively via `parentPort.postMessage`.

## Rules
- **Reuse buffers**: one read buffer per worker (a `ScanBuffer` from
  [byteScan.ts](../../src/byteScan.ts), i.e. the same memory seen as
  bytes and as 32-bit words), never one per read chunk. For buffers
  transferred to main, allocate the next batch fresh.
- **Synchronous I/O on purpose** (`readSync` / `writeSync`): the thread
  has nothing else to do, and it keeps libuv's 4-thread pool free for the
  extension host — scrolling stays responsive during a search.
- **Descriptors: `openSync` / `closeSync`, never a `FileHandle`**. A
  worker is terminated as soon as its result is in, or on abort. Node
  closes the raw descriptors of a terminated worker, but a worker
  terminated while an asynchronous `FileHandle.close()` is still pending
  leaves that descriptor open until the extension host exits (measured
  with the previous `await fd.close()` after `postMessage`: about one
  index build in three). On Windows the file can then never be replaced
  again — every save fails with `EPERM` whatever the retries; on Linux
  the bytes of a replaced file stay allocated. Close the descriptor
  synchronously, and let the main thread await `terminate()` before any
  rename.
- **Transferables**: post typed arrays via `[arr.buffer]` as the 2nd
  argument of `postMessage`. **Never reuse a buffer after transferring
  it** (it is neutered).
- **Batch size** = 16,384 hits (160 KB in `Uint32×2 + Uint16`; the line
  array is a `Float64Array` past 2^32 lines). Aligned with
  `HIT_CHUNK_SIZE` in [hitStore.ts](../../src/hitStore.ts).
- **Range boundaries**: received from main. Search ranges are **aligned
  on line starts** via the `SparseLineIndex` anchors — do not re-align.
  Index ranges are plain byte ranges: each worker counts its own `\n`
  and returns one anchor per `step` newlines; the main thread turns them
  into global line numbers.
- **Counting `\n`**: use `countNewlines` (word-at-a-time, steady
  throughput whatever the line length). Never `toString` then split, and
  no `indexOf(0x0a)` loop — it collapses on very short lines.
- **Never record every line start**: memory must stay O(lines / step).
- **No regex on the literal path**. The regex path is separate
  (`runRegex`), much slower, and should only be used if `opts.isRegex`
  is true.
- **Literal scan algorithm** (cf. O(N²) bug fix): linear traversal of
  the chunk jumping match-to-match via `Buffer.indexOf`. Count `\n`s
  between matches to keep `lineNo` up to date. **Never** look up the
  pattern bounded by "end of line" via a search through the entire
  remaining chunk — that's O(chunk × lines).
- Whole-word: check `before` and `after` bytes directly, no string
  conversion. A rejected candidate restarts the lookup one byte further
  (the next match may overlap it).
- Case-insensitive: lower-case each chunk once into a second reused
  buffer (`lowerAsciiInto`). Not per line.
- **Hit cap**: the main thread stops the search once `maxHits` hits are
  stored; a worker must tolerate being terminated at any point.
- **Replace worker**: it creates and writes the temporary file itself
  (exclusive create, attributes of the original) and returns the anchors
  of the *new* file with its result. Whatever does not have to change is
  copied as raw bytes: the literal engine never decodes anything, the
  regex engine re-encodes only the lines that match (their terminator
  and every other line are written back untouched).

## Anti-patterns
- ❌ `parentPort.postMessage({hits: bigArray})` without transferable.
- ❌ `Buffer.allocUnsafe(CHUNK)` on every iteration of the read loop
  (unless transferred).
- ❌ `chunk.toString('utf8')` to scan (UTF-8 decode is expensive; stay
  in bytes via `Buffer.indexOf`).
- ❌ `JSON.stringify` in the worker for transfer.
- ❌ `console.log` (will be silent).
- ❌ Scan loop without any yield if the segment is huge (depends on
  usage — currently OK since main throttles the UI).

## Columns without decoding
The **column** of a hit is a number of UTF-16 code units from the start
of the line (what the webview's strings use). It is counted on the bytes,
incrementally from the previous hit of the same line:
```ts
colUnits += utf16Units(rawBytes, colPos, found);
colPos = found;
emit(lineNo, colUnits, needleUnits);
```
No string is created, and a line holding many hits is walked once, not
once per hit. Only the regex engines decode text, line by line.
