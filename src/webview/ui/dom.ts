type ElementType<T extends Element> = abstract new () => T;

/** The page element with this id; the page is built with it, so its absence is a bug. */
export function byId<T extends HTMLElement>(id: string, type: ElementType<T>): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) throw new Error(`Missing #${id}`);
  return element;
}

export function within<T extends Element>(parent: ParentNode, selector: string, type: ElementType<T>): T {
  const element = parent.querySelector(selector);
  if (!(element instanceof type)) throw new Error(`Missing ${selector}`);
  return element;
}

/** Inputs keep the browser's own selection and keys. */
export function isInputElement(target: EventTarget | null): boolean {
  return target instanceof Element && (target.tagName === "INPUT" || target.tagName === "TEXTAREA");
}

export function clearNativeSelection(): void {
  try {
    window.getSelection()?.removeAllRanges();
  } catch {
    // Nothing selected to clear.
  }
}
