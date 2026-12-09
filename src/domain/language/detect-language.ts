import { languageByExtension } from "./language-table";

/** The extension of a bare file name, as Node's `path.extname` reads it:
 *  ".env" and ".." have none, "file." has ".". */
export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0 || fileName === "..") return "";
  return fileName.slice(dot);
}

/** The language a file is colored as, from its name alone. */
export function detectLanguage(fileName: string): string {
  const name = fileName.toLowerCase();
  if (name === "dockerfile" || name.endsWith(".dockerfile")) return "dockerfile";
  if (name === "makefile" || name === "gnumakefile") return "makefile";
  if (name === "cmakelists.txt") return "cmake";
  return languageByExtension.get(extensionOf(name)) ?? "plaintext";
}
