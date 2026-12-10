export interface FileIdentity {
  size: number;
  mtimeMs: number;
  /** Bytes [0, extent) the index covered, sampled into `digest`. */
  extent: number;
  digest: string;
}

export interface FileStat {
  size: number;
  mtimeMs: number;
}

/** Pending edits are kept by line number: in a file another program
 *  rewrote, they would land on unrelated content. */
export interface FileProbe {
  stat(filePath: string): Promise<FileStat>;
  identify(filePath: string, extent: number): Promise<FileIdentity | undefined>;
  /** True when the file is untouched, or was only appended to. */
  stillDescribes(filePath: string, identity: FileIdentity, stat?: FileStat): Promise<boolean>;
  isSameFile(first: string, second: string): Promise<boolean>;
}
