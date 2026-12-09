/** Where a frame takes its first line from when scrollTop cannot be trusted:
 *  in a compressed scrollbar one pixel spans several lines. -1 = free. */
export class ViewAnchors {
  /** The line to center: a jump, a search hit. */
  anchorLine = -1;
  /** The line pinned at the top: a scrollbar arrow step. */
  topAnchorLine = -1;
  /** True while a scroll we caused is in flight: its event keeps the anchors. */
  programmaticScroll = false;
}
