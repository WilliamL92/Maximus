import { Viewport } from "../application/ports/Viewport";
import { clearNativeSelection } from "./dom";

export class ViewportView implements Viewport {
  constructor(
    readonly element: HTMLElement,
    private readonly spacer: HTMLElement,
  ) {}

  scrollTop(): number {
    return this.element.scrollTop;
  }

  setScrollTop(px: number): void {
    this.element.scrollTop = px;
  }

  clientHeight(): number {
    return this.element.clientHeight;
  }

  scrollHeight(): number {
    return this.element.scrollHeight;
  }

  setSpacerHeight(px: number): void {
    this.spacer.style.height = `${px}px`;
  }

  focus(): void {
    this.element.focus();
  }

  clearNativeSelection(): void {
    clearNativeSelection();
  }
}
