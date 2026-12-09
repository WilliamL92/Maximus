#!/usr/bin/env node
// Writes a TrueType font with blank glyphs and real CJK advances: 1 em for
// ideographs, kana and full-width forms, ½ em for half-width forms. The
// layout tests take it as the CJK fallback, so Japanese and Chinese measure
// as they do on a device, the same on every machine, without a 16 MB font.
// Usage: node tools/cjk-metrics-font.mjs <out.ttf>
import { writeFileSync } from "node:fs";

const em = 1000;
const ascender = 1160;
const descender = -288;
const halfWidth = [[0xff61, 0xffdc], [0xffe8, 0xffee]];
const fullWidth = [
  [0x3000, 0x33ff], [0x3400, 0x4dbf], [0x4e00, 0x9fff], [0xf900, 0xfaff],
  [0xfe30, 0xfe4f], [0xff01, 0xff60], [0xffe0, 0xffe6],
];

const u16 = (v) => [(v >> 8) & 0xff, v & 0xff];
const i16 = (v) => u16(v < 0 ? v + 0x10000 : v);
const u32 = (v) => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
const zeros = (n) => new Array(n).fill(0);
const ascii = (text) => [...text].map((c) => c.charCodeAt(0));
const repeat = (count, bytes) => Array.from({ length: count }, () => bytes).flat();
const sizeOf = ([first, last]) => last - first + 1;

const segments = [];
let numGlyphs = 1;
for (const range of [...halfWidth, ...fullWidth]) {
  segments.push({ first: range[0], last: range[1], glyph: numGlyphs });
  numGlyphs += sizeOf(range);
}
const halfCount = halfWidth.reduce((sum, range) => sum + sizeOf(range), 0);
const numberOfHMetrics = halfCount + 2;

function cmap() {
  const segs = [...segments, { first: 0xffff, last: 0xffff, delta: 1 }].sort((a, b) => a.first - b.first);
  const log = Math.floor(Math.log2(segs.length));
  const body = [
    ...u16(segs.length * 2), ...u16(2 ** log * 2), ...u16(log), ...u16(segs.length * 2 - 2 ** log * 2),
    ...segs.flatMap((s) => u16(s.last)), ...u16(0),
    ...segs.flatMap((s) => u16(s.first)),
    ...segs.flatMap((s) => u16(s.delta ?? (s.glyph - s.first + 0x10000) & 0xffff)),
    ...segs.flatMap(() => u16(0)),
  ];
  return [...u16(0), ...u16(1), ...u16(3), ...u16(1), ...u32(12), ...u16(4), ...u16(6 + body.length), ...u16(0), ...body];
}

function glyf() {
  const square = [
    ...i16(1), ...i16(0), ...i16(0), ...i16(500), ...i16(500), ...u16(3), ...u16(0), 1, 1, 1, 1,
    ...[0, 0, 500, 0].flatMap(i16), ...[0, 500, 0, -500].flatMap(i16),
  ];
  return [...square, ...zeros((4 - (square.length % 4)) % 4)];
}

function name() {
  const records = [
    [1, "CJK Metrics"], [2, "Regular"], [3, "CJK Metrics Regular"],
    [4, "CJK Metrics"], [5, "Version 1.0"], [6, "CJKMetrics-Regular"],
  ];
  const strings = records.map(([, text]) => [...text].flatMap((c) => u16(c.charCodeAt(0))));
  let offset = 0;
  const entries = records.flatMap(([id], i) => {
    const entry = [...u16(3), ...u16(1), ...u16(0x409), ...u16(id), ...u16(strings[i].length), ...u16(offset)];
    offset += strings[i].length;
    return entry;
  });
  return [...u16(0), ...u16(records.length), ...u16(6 + records.length * 12), ...entries, ...strings.flat()];
}

function os2() {
  return [
    ...u16(4), ...i16(em), ...u16(400), ...u16(5), ...u16(0), ...zeros(20), ...i16(0), ...zeros(10),
    ...u32(0), ...u32(0x20000), ...u32(0), ...u32(0), ...ascii("NONE"),
    ...u16(0x40), ...u16(0x3000), ...u16(0xffee), ...i16(880), ...i16(-120), ...i16(0),
    ...u16(ascender), ...u16(-descender), ...u32(0x20000), ...u32(0),
    ...i16(500), ...i16(700), ...u16(0), ...u16(0x3000), ...u16(0),
  ];
}

const outline = glyf();
const tables = {
  "OS/2": os2(),
  cmap: cmap(),
  glyf: outline,
  head: [
    ...u32(0x10000), ...u32(0x10000), ...u32(0), ...u32(0x5f0f3cf5), ...u16(0x000b), ...u16(em), ...zeros(16),
    ...i16(0), ...i16(descender), ...i16(em), ...i16(ascender), ...u16(0), ...u16(8), ...i16(2), ...i16(0), ...i16(0),
  ],
  hhea: [
    ...u32(0x10000), ...i16(ascender), ...i16(descender), ...i16(0), ...u16(em), ...i16(0), ...i16(0),
    ...i16(em), ...i16(1), ...i16(0), ...i16(0), ...zeros(8), ...i16(0), ...u16(numberOfHMetrics),
  ],
  hmtx: [
    ...u16(em), ...i16(0), ...repeat(halfCount, [...u16(em / 2), ...i16(0)]), ...u16(em), ...i16(0),
    ...repeat(numGlyphs - numberOfHMetrics, i16(0)),
  ],
  loca: [...u16(0), ...repeat(numGlyphs, u16(outline.length / 2))],
  maxp: [...u32(0x10000), ...u16(numGlyphs), ...u16(4), ...u16(1), ...zeros(4), ...u16(2), ...zeros(16)],
  name: name(),
  post: [...u32(0x30000), ...zeros(28)],
};

function checksum(bytes) {
  let sum = 0;
  for (let i = 0; i < bytes.length; i += 4) {
    sum = (sum + ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | (bytes[i + 3] ?? 0))) >>> 0;
  }
  return sum;
}

const tags = Object.keys(tables).sort();
const log = Math.floor(Math.log2(tags.length));
const directory = [...u32(0x10000), ...u16(tags.length), ...u16(2 ** log * 16), ...u16(log), ...u16((tags.length - 2 ** log) * 16)];
const data = [];
let headOffset = 0;
for (const tag of tags) {
  const padded = [...tables[tag], ...zeros((4 - (tables[tag].length % 4)) % 4)];
  const offset = 12 + tags.length * 16 + data.length;
  if (tag === "head") headOffset = offset;
  directory.push(...ascii(tag), ...u32(checksum(padded)), ...u32(offset), ...u32(tables[tag].length));
  data.push(...padded);
}
const font = Buffer.from([...directory, ...data]);
font.writeUInt32BE((0xb1b0afba - checksum([...font])) >>> 0, headOffset + 8);
writeFileSync(process.argv[2], font);
console.log(`${process.argv[2]}: ${numGlyphs} glyphs, ${font.length} bytes`);
