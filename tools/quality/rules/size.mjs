import config from "../config.mjs";

export function physicalLines(text) {
  if (text.length === 0) return 0;
  const lines = text.split(/\r\n|\r|\n/);
  return /\r?\n$|\r$/.test(text) ? lines.length - 1 : lines.length;
}

export function checkSize(file, text) {
  const lines = physicalLines(text);
  if (lines <= config.maxLines) return [];
  return [`${file}: ${lines} lines (max ${config.maxLines}) — split it by responsibility`];
}
