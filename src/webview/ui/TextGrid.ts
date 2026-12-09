const fallbackLineHeight = 18;
const fallbackCharWidth = 8;
/** The gutter's right padding and the text's left padding, in the styles. */
const gutterPadding = 12;
const textPadding = 12;

/** The monospace grid the text sits on, measured once when the file opens:
 *  columns map to pixels with no DOM measurement per click or per row. */
export class TextGrid {
  charWidth = fallbackCharWidth;

  constructor(private readonly rendered: HTMLElement) {}

  /** Measures a row and a character; returns the row height. */
  measure(): number {
    const lineHeight = this.measureLineHeight();
    this.charWidth = measureCharWidth();
    return lineHeight;
  }

  /** The x of column 0 from the viewport's left edge. */
  contentLeft(): number {
    const css = getComputedStyle(document.documentElement);
    const gutter = parseFloat(css.getPropertyValue("--gutter-width")) || 70;
    return gutter + gutterPadding + textPadding;
  }

  private measureLineHeight(): number {
    const probe = document.createElement("div");
    probe.className = "row";
    const gutter = document.createElement("span");
    gutter.className = "gutter";
    gutter.textContent = "1";
    const content = document.createElement("span");
    content.className = "content";
    content.textContent = "M";
    probe.append(gutter, content);
    this.rendered.appendChild(probe);
    const height = probe.getBoundingClientRect().height || fallbackLineHeight;
    this.rendered.removeChild(probe);
    document.documentElement.style.setProperty("--line-height", `${height}px`);
    return height;
  }
}

/** `.content` stretches to the row, so the probe is an inline-block outside
 *  the flex layout: its width is the text's own. */
function measureCharWidth(): number {
  const probe = document.createElement("span");
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  probe.style.display = "inline-block";
  probe.style.whiteSpace = "pre";
  probe.style.fontFamily = getComputedStyle(document.body).fontFamily;
  probe.style.fontSize = getComputedStyle(document.body).fontSize;
  probe.textContent = "M".repeat(200);
  document.body.appendChild(probe);
  const width = probe.getBoundingClientRect().width / 200;
  document.body.removeChild(probe);
  return width > 0 ? width : fallbackCharWidth;
}
