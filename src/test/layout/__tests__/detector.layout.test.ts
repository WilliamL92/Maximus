import { describe, expect, it } from "vitest";
import { findControlOverflows } from "../controls";
import { findOverflows } from "../overflow";
import { atRest } from "../scene";

// The detector reads layout boxes, not pixels: what a scroller keeps below the
// fold is judged like what shows, with no scrolling, and only the faults count.
function box(tag: string, css: string, ...children: Array<Node | string>): HTMLElement {
  const element = document.createElement(tag);
  element.style.cssText = css;
  element.append(...children);
  return element;
}

const rows = () => Array.from({ length: 40 }, (_, row) => box("p", "height: 40px; margin: 0", `Row ${row}`));
const tooLong = () => box("button", "width: 80px; white-space: nowrap; background: #333", "A label too long for its button");
const cut = () => box("div", "width: 96px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis", "Words cut short by an ellipsis");

async function faultsIn(view: HTMLElement): Promise<string[]> {
  document.body.replaceChildren(view);
  await atRest();
  return [...findOverflows(), ...findControlOverflows()].map(({ text, how }) => `${text} ${how}`);
}

describe("the overflow detector", () => {
  it("judges what lies below the fold of a scroller", async () => {
    const scroller = box("div", "height: 300px; overflow-y: auto; border: 1px solid #888", ...rows(), tooLong(), cut());
    expect(await faultsIn(scroller)).toEqual([
      "A label too long for its button spills out of",
      "Words cut short by an ellipsis cut by",
    ]);
  });

  it("passes a label that wraps in its button", async () => {
    const wraps = box("button", "width: 80px; background: #333", "A label too long for one line");
    expect(await faultsIn(box("div", "", wraps))).toEqual([]);
  });

  it("finds a placeholder wider than its field", async () => {
    const field = document.createElement("input");
    field.placeholder = "A placeholder far too long for its field";
    field.style.width = "80px";
    expect(await faultsIn(box("div", "", field))).toEqual(["A placeholder far too long for its field cut by"]);
  });
});
