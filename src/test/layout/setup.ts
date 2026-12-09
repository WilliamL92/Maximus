import "../../webview/ui/styles/index.css";

// Stand-ins for VS Code's theme draw every box a theme draws. Liberation Mono,
// which CI's Chromium has, measures like Courier New; CJK falls back to a
// metrics-only face, 1 em an ideograph or a kana, the same on every machine.
const cjkBlocks = "U+3000-33FF, U+3400-4DBF, U+4E00-9FFF, U+F900-FAFF, U+FE30-FE4F, U+FF01-FFEE";
const cjkMetrics = `url(${new URL("./cjk-metrics.ttf", import.meta.url).href})`;
document.fonts.add(await new FontFace("CJK Metrics", cjkMetrics, { unicodeRange: cjkBlocks }).load());

const fonts = { family: '"Courier New", "Liberation Mono", "CJK Metrics", monospace', size: "14px", weight: "normal" };
const themed = new Set<string>();
for (const sheet of document.styleSheets) {
  for (const rule of sheet.cssRules) {
    for (const [, name] of rule.cssText.matchAll(/var\((--vscode-[\w-]+)/g)) themed.add(name);
  }
}
for (const name of themed) {
  const font = /font-(family|size|weight)$/.exec(name)?.[1] as keyof typeof fonts | undefined;
  document.documentElement.style.setProperty(name, font ? fonts[font] : "#3c3c3c");
}
await document.fonts.load(`14px ${fonts.family}`, "Aé日本");

// A bar is judged at rest, not halfway through a spin.
const still = document.createElement("style");
still.textContent = "*, *::before, *::after { transition: none !important; animation: none !important; }";
document.head.append(still);
