/** The scrolling element, and the spacer that gives it the file's height. */
export interface Viewport {
  scrollTop(): number;
  setScrollTop(px: number): void;
  clientHeight(): number;
  scrollHeight(): number;
  setSpacerHeight(px: number): void;
  focus(): void;
  clearNativeSelection(): void;
}
