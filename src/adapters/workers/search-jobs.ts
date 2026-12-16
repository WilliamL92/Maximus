import { SearchedFile } from "../../application/ports/SearchEngine";
import { lineMarksWithin } from "../../domain/index/line-marks";
import { workerRegex } from "../../domain/search/matcher";
import { SearchQuery } from "../../protocol/WebviewRequest";
import { ScanRange } from "./scan-range";
import { SearchJob } from "./worker-jobs";

/** One job a range, each range starting on an index anchor; the pattern is
 *  checked once, here, rather than in every worker. */
export function searchJobs(file: SearchedFile, query: SearchQuery, ranges: readonly ScanRange[], pick?: SearchJob["pick"]): SearchJob[] {
  const regex = query.isRegex ? workerRegex(query) : undefined;
  const needle = Buffer.from(query.query, "utf8");
  return ranges.map(({ startByte, endByte, startLine }, workerId) => ({
    kind: "search",
    filePath: file.path,
    startByte,
    endByte,
    startLine,
    marks: lineMarksWithin(file.index, { startByte, endByte }),
    workerId,
    needle,
    caseInsensitive: !query.caseSensitive,
    wholeWord: query.wholeWord && !query.isRegex,
    isRegex: query.isRegex,
    regexSource: regex?.source,
    regexFlags: regex?.flags,
    pick,
  }));
}
