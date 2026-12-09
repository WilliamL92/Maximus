/* global acquireVsCodeApi, hljs */
(() => {
  const vscode = acquireVsCodeApi();
  const cfg = window.HFV_CONFIG || { bufferLines: 20 };

  const viewport = document.getElementById('viewport');
  const spacer = document.getElementById('spacer');
  const rendered = document.getElementById('rendered');
  const statusEl = document.getElementById('status');
  const dirtyEl = document.getElementById('dirty');
  const saveBtn = document.getElementById('saveBtn');
  const saveIndicator = document.getElementById('saveIndicator');
  const saveLabel = document.getElementById('saveLabel');
  const progressBar = document.getElementById('progressBar');
  const progressFill = document.getElementById('progressFill');
  const progressLabel = document.getElementById('progressLabel');
  const searchBar = document.getElementById('searchBar');
  const searchInput = document.getElementById('searchInput');
  const searchCount = document.getElementById('searchCount');
  const csCheck = document.getElementById('caseSensitive');
  const wwCheck = document.getElementById('wholeWord');
  const reCheck = document.getElementById('isRegex');
  const replaceRow = document.getElementById('replaceRow');
  const replaceInput = document.getElementById('replaceInput');
  const replaceAllBtn = document.getElementById('replaceAllBtn');
  const replaceProgress = document.getElementById('replaceProgress');
  const searchProgressBar = document.getElementById('searchProgressBar');
  const searchProgressFill = searchProgressBar.querySelector('.mxs-mini-fill');
  const searchProgressLabel = searchProgressBar.querySelector('.mxs-mini-label');
  const replaceProgressBar = document.getElementById('replaceProgressBar');
  const replaceProgressFill = replaceProgressBar.querySelector('.mxs-mini-fill');
  const replaceProgressLabel = replaceProgressBar.querySelector('.mxs-mini-label');
  const gotoBar = document.getElementById('gotoBar');
  const gotoInput = document.getElementById('gotoInput');
  const gotoHint = document.getElementById('gotoHint');

  const state = {
    totalLines: 0,
    lineHeight: 18,
    language: 'plaintext',
    cache: new Map(),       // line -> string
    pending: new Map(),     // requestId -> {start,end}
    inFlight: new Set(),    // line numbers currently requested (dedupe across renders)
    nextReqId: 1,
    /** Bumped whenever line numbers may have changed (a local edit that
     *  adds/removes lines, or a notification from the extension). The
     *  answer to a request issued before the bump describes another
     *  numbering: it is dropped and the lines are asked again. */
    viewEpoch: 0,
    /** line -> first request id allowed to overwrite it. Set when a line
     *  is edited locally or invalidated, so that an older answer still on
     *  its way back cannot put its previous content back. */
    lineGuard: new Map(),
    /** requestId of an editRange that could not be applied locally (the
     *  lines at its ends were not loaded): until its answer arrives the
     *  view is not up to date and editing waits. 0 = none. */
    rangeReplyWanted: 0,
    /** Number of edits sent to the extension. Its messages say how many
     *  it had handled when it wrote them (`seen`): when fewer, edits of
     *  ours were still on their way and our view is ahead of the message. */
    editsSent: 0,
    /** Revision of the document this view was built from. Sent with every
     *  edit: the extension only applies an edit that carries its current
     *  revision, i.e. one that was not computed from lines it has changed
     *  in the meantime (undo, revert, Replace All…). */
    rev: 0,
    visibleStart: 0,
    visibleEnd: 0,
    dirty: false,
    // --- Search ---
    // No more local hit storage: the source of truth is the extension
    // (compact typed arrays in HitStore). The webview only loads visible
    // hits via a `queryHitsRange` request per scroll window, and the
    // current hits via `queryHitNav`. Webview RAM: O(visible).
    totalHits: 0,
    /** true when the extension stopped collecting hits (too many). */
    hitsTruncated: false,
    searchActive: false,         // search in progress (streaming counter)
    currentHit: null,            // current {line, column, length, index}
    currentHitIndex: -1,         // -1 = none selected
    /** Cache of hits per line for the window covering the visible area. */
    hitsByLine: new Map(),       // line -> [{column, length, index}]
    /** Range [from,to] covered by the current cache (-1 = empty / invalid). */
    cachedFrom: -1,
    cachedTo: -1,
    /** requestId of the last queryHitsRange sent (anti-late-response). */
    rangeReqId: 0,
    /** Throttle of range requests during scrolling. */
    rangeReqDebounce: null,
    /** requestId of the last queryHitNav sent. */
    navReqId: 0,
    searchReqId: 0,
    // (currentEditing field removed — the editor is always editable via
    // the custom caret model; no per-row contentEditable mode.)
    // Navigation anchor: when we jump to a specific line (gotoHit, jump-to),
    // we store here the line number to display in the center of the
    // viewport. render() honors this anchoring in priority over the
    // calculation derived from scrollTop, which suffers from precision
    // loss when the virtual scrollbar is compressed (files of several
    // million lines).
    anchorLine: -1,
    /** Pin the FIRST visible line directly, bypassing scrollTop math.
     *  Used by the scrollbar arrow snap path: in compressed mode the
     *  ratio scrollTop/maxScroll has < 1 line of resolution, so writing
     *  a new scrollTop is a no-op. Setting this field makes render()
     *  display exactly that line at the top, regardless of scrollTop.
     *  Cleared on any user wheel/key/drag/click. -1 = inactive. */
    topAnchorLine: -1,
    programmaticScroll: false,
    // Indexing state: search and replace are queued as long as `indexReady`
    // is false, and a clear message is shown to the user. The progress
    // bars for indexing, search and replace display a percentage rounded
    // to one decimal (toFixed(1)).
    indexReady: false,
    pendingSearch: false,   // Ctrl+F request issued before the index finished
    /** True during a Replace All: editing is blocked to avoid a local
     *  setLine being overwritten by the file rewrite on disk. */
    replaceLocked: false,
    pendingReplace: null,   // {query, replacement, ...} if requested too early
    // Virtual scrollbar: browsers cap an element's height at ~33.5M px.
    // For files of millions of lines we have to "compress" the scrollbar
    // and remap scrollTop.
    virtualHeight: 0,       // totalLines * lineHeight (logical space)
    spacerHeight: 0,        // actual spacer height (≤ MAX_SPACER_PX)
    scale: 1,               // spacerHeight / virtualHeight (≤1)
    // ---- Navigation caret + selection -------------------------------
    // Real text-editor-style caret that exists outside contenteditable.
    // - `caret` = current head position {line, col}.
    // - `selAnchor` = anchor of an active selection, or null.
    // - `preferCol` = column kept across vertical moves (Up/Down) so
    //   crossing short lines doesn't permanently shrink the column.
    // - `charWidth` = monospace char width measured at init; used to map
    //   col ↔ x without DOM measurement on every render (O(1) per row).
    caret: null,            // { line, col } | null until first interaction
    selAnchor: null,        // { line, col } | null
    preferCol: 0,
    charWidth: 0,
    // Mouse drag-select. We keep the pointerId and a periodic auto-scroll
    // timer that steps ±1 line every ~50 ms when the mouse is past the
    // viewport edge — explicit precision over the default browser
    // burst-scroll.
    dragSelecting: false,
    dragPointerId: -1,
    autoScrollTimer: 0,
    autoScrollDir: 0,
    lastMouseClientX: 0,
    // Scrollbar arrow snap: track scrollTop deltas. When a small
    // user-initiated scroll happens (no preceding wheel/key/programmatic),
    // we snap to ±1 line — matches what clicking the native scrollbar
    // arrow buttons does.
    lastScrollTop: 0,
    lastWheelAt: 0,
    lastKeyScrollAt: 0,
    snapEnabled: true,
  };
  const MAX_SPACER_PX = 30_000_000;

  // ---- Native selection suppression ------------------------------------
  // The editor uses a fully custom caret + selection overlay. Native
  // browser text selection must be completely suppressed so it doesn't
  // compete with the custom overlays or steal pointer/keyboard events.
  function isInInputContext(el) {
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
  }
  function clearNativeSelection() {
    try { window.getSelection()?.removeAllRanges(); } catch { /* */ }
  }
  // Prevent the browser from ever starting a native text selection in the
  // viewport. `user-select: none` in CSS handles the visual side, but
  // `selectstart` prevention is needed to stop the selection API from
  // creating ranges that interfere with our pointer events and Ctrl+A.
  document.addEventListener('selectstart', (e) => {
    if (isInInputContext(e.target)) return;
    e.preventDefault();
  });
  // `selectstart` is NOT fired for Ctrl+A on most browsers — only `select`
  // and `selectionchange` are. We watch `selectionchange` so any native
  // selection that slips past `selectstart` (Ctrl+A, programmatic, drag
  // race) is wiped before it can be drawn on top of our custom overlay.
  // Skip when the user is interacting with a real input — those need a
  // real native selection to function (caret position, copy/paste).
  document.addEventListener('selectionchange', () => {
    if (isInInputContext(document.activeElement)) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    sel.removeAllRanges();
  });

  // Tells the extension that the webview is ready to receive messages.
  vscode.postMessage({ type: 'webviewReady' });

  function setStatus(s) { statusEl.textContent = s; }
  function setProgress(pct, label) {
    if (pct == null) {
      progressBar.classList.add('indeterminate');
      progressFill.style.width = '';
    } else {
      progressBar.classList.remove('indeterminate');
      progressFill.style.width = Math.max(0, Math.min(100, pct)) + '%';
    }
    if (label !== undefined) progressLabel.textContent = label;
  }
  function hideProgress() { progressBar.classList.add('hidden'); }
  function showProgress() { progressBar.classList.remove('hidden'); }
  function setDirty(d) {
    state.dirty = d;
    dirtyEl.textContent = d ? '● modified' : '';
  }

  /** Updates a mini-bar (search/replace). pct: 0..100 or null to hide. */
  function setMiniProgress(barEl, fillEl, labelEl, pct, prefix) {
    if (pct == null) {
      barEl.classList.add('hidden');
      fillEl.style.width = '0%';
      return;
    }
    barEl.classList.remove('hidden');
    const clamped = Math.max(0, Math.min(100, pct));
    fillEl.style.width = clamped + '%';
    labelEl.textContent = `${prefix} ${clamped.toFixed(1)}%`;
  }
  function setSearchProgress(pct) {
    setMiniProgress(searchProgressBar, searchProgressFill, searchProgressLabel, pct, 'Searching…');
  }
  function setReplaceProgress(pct, replacements) {
    if (pct == null) {
      setMiniProgress(replaceProgressBar, replaceProgressFill, replaceProgressLabel, null, '');
      return;
    }
    const clamped = Math.max(0, Math.min(100, pct));
    replaceProgressBar.classList.remove('hidden');
    replaceProgressFill.style.width = clamped + '%';
    const suffix = replacements != null ? ` (${replacements.toLocaleString()})` : '';
    replaceProgressLabel.textContent = `Replacing… ${clamped.toFixed(1)}%${suffix}`;
  }

  // ---- Layout ------------------------------------------------------------
  function measureLineHeight() {
    const probe = document.createElement('div');
    probe.className = 'row';
    probe.innerHTML = '<span class="gutter">1</span><span class="content">M</span>';
    rendered.appendChild(probe);
    const h = probe.getBoundingClientRect().height || 18;
    rendered.removeChild(probe);
    state.lineHeight = h;
    document.documentElement.style.setProperty('--line-height', h + 'px');
  }

  /**
   * Measures the width of a monospace character, in CSS pixels. Called
   * once after measureLineHeight(). Result cached on `state.charWidth`
   * so caret/selection rendering stays O(1) per row instead of doing a
   * DOM measurement per click.
   *
   * Note: `.content` uses `flex: 1` which would stretch its bounding
   * rect to the full row width, completely defeating any measurement.
   * We instead append an *inline-block* probe span with `white-space:pre`
   * and the editor font, outside the flex layout, so its width reflects
   * the actual rendered text width.
   */
  function measureCharWidth() {
    const probe = document.createElement('span');
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    probe.style.display = 'inline-block';
    probe.style.whiteSpace = 'pre';
    probe.style.fontFamily = getComputedStyle(document.body).fontFamily;
    probe.style.fontSize = getComputedStyle(document.body).fontSize;
    probe.textContent = 'M'.repeat(200);
    document.body.appendChild(probe);
    const w = probe.getBoundingClientRect().width / 200;
    document.body.removeChild(probe);
    state.charWidth = w > 0 ? w : 8;
  }

  /** The stylesheet reserves room for 8-digit line numbers. Files with
   *  hundreds of millions of lines need more, or the numbers are clipped. */
  const DEFAULT_GUTTER_PX = 70;

  /** Returns the gutter+padding offset (left of the very first column).
   *  Read from the stylesheet once: this runs on every render and on every
   *  pointer event, and `getComputedStyle` forces a style recalculation. */
  let contentLeft = -1;
  function contentLeftOffset() {
    if (contentLeft < 0) {
      const css = getComputedStyle(document.documentElement);
      const gutter = parseFloat(css.getPropertyValue('--gutter-width')) || DEFAULT_GUTTER_PX;
      // .gutter is content-box: real width = 70 + padding-right(12).
      // .content adds its own padding-left: 12. So text starts at 70+12+12.
      contentLeft = gutter + 12 + 12;
    }
    return contentLeft;
  }

  function updateGutterWidth() {
    const digits = String(Math.max(1, state.totalLines)).length;
    const needed = Math.ceil(digits * (state.charWidth || 8)) + 4;
    const root = document.documentElement;
    if (needed > DEFAULT_GUTTER_PX) root.style.setProperty('--gutter-width', needed + 'px');
    else root.style.removeProperty('--gutter-width');
    contentLeft = -1;
  }

  // ---- Rendering ---------------------------------------------------------
  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // Highlighted HTML of the lines recently drawn: line -> { text, html }.
  // render() rebuilds every visible row on each scroll event, caret move
  // and keystroke; without this each of them runs the highlighter again on
  // lines that did not change. An entry is only used when the text still
  // matches, so stale entries are harmless.
  const hlCache = new Map();
  let hlCacheChars = 0;
  const HL_CACHE_MAX_CHARS = 8 * 1024 * 1024;
  function highlightCached(lineNo, text) {
    const hit = hlCache.get(lineNo);
    if (hit !== undefined && hit.text === text) return hit.html;
    const html = highlight(text);
    if (hlCacheChars > HL_CACHE_MAX_CHARS) { hlCache.clear(); hlCacheChars = 0; }
    hlCache.set(lineNo, { text, html });
    hlCacheChars += html.length;
    return html;
  }
  function clearHighlightCache() { hlCache.clear(); hlCacheChars = 0; }

  function highlight(line) {
    if (state.language === 'csv') return colorizeDelimited(line, ',');
    if (state.language === 'tsv') return colorizeDelimited(line, '\t');
    if (state.language === 'psv') return colorizeDelimited(line, '|');
    if (state.language === 'plaintext' || !window.hljs) {
      return escapeHtml(line);
    }
    // Resolved once: avoids a per-line getLanguage lookup and allows us to
    // bail early to plaintext if the language wasn't bundled.
    if (state.hljsLang === undefined) {
      state.hljsLang = hljs.getLanguage(state.language) ? state.language : null;
    }
    if (!state.hljsLang) return escapeHtml(line);
    try {
      return hljs.highlight(line, { language: state.hljsLang, ignoreIllegals: true }).value;
    } catch {
      return escapeHtml(line);
    }
  }

  function colorizeDelimited(line, sep) {
    // Very lightweight: alternate columns by color. Avoids depending on a
    // heavy parser; for real CSV tokenization we'd handle quoting.
    const cols = line.split(sep);
    const sepHtml = sep === '\t'
      ? '<span class="hljs-comment">\u2192</span>'  // → visible for tabs
      : `<span class="hljs-comment">${escapeHtml(sep)}</span>`;
    return cols
      .map((c, i) => `<span class="hljs-${i % 2 ? 'string' : 'number'}">${escapeHtml(c)}</span>`)
      .join(sepHtml);
  }

  function applyHitsToHtml(htmlHighlighted, plainLine, lineNo) {
    // Highlights SEARCH matches on top of the HTML produced by highlight.js,
    // without losing syntax coloring.
    //
    // Strategy: parse the HTML in a temporary container then walk the text
    // nodes (which contain decoded text, not HTML entities). For each hit
    // whose range [col, col+len) overlaps a text node, we split the text
    // node into (before, <mark>match</mark>, after). The <span
    // class="hljs-*"> are not touched: coloring is preserved, even when
    // the hit crosses several tokens.
    const lineHits = state.hitsByLine.get(lineNo);
    if (!lineHits || lineHits.length === 0) return htmlHighlighted;

    const container = document.createElement('span');
    container.innerHTML = htmlHighlighted;

    // Build the flat list of text nodes with their plain-text offsets.
    // (depth-first traversal, document order.)
    const textNodes = [];
    let totalLen = 0;
    const walk = (node) => {
      for (let i = 0; i < node.childNodes.length; i++) {
        const c = node.childNodes[i];
        if (c.nodeType === Node.TEXT_NODE) {
          textNodes.push({ node: c, start: totalLen, end: totalLen + c.nodeValue.length });
          totalLen += c.nodeValue.length;
        } else if (c.nodeType === Node.ELEMENT_NODE) {
          walk(c);
        }
      }
    };
    walk(container);

    // Safety: if the decoded length doesn't match the plain line, bail to
    // safe raw mode (avoids any highlight offset).
    if (totalLen !== plainLine.length) {
      let out = '';
      let pos = 0;
      for (const h of lineHits) {
        out += escapeHtml(plainLine.slice(pos, h.column));
        const isCurrent = state.currentHit !== null && state.currentHit.index === h.index;
        out += `<mark class="hit${isCurrent ? ' current' : ''}">${escapeHtml(plainLine.slice(h.column, h.column + h.length))}</mark>`;
        pos = h.column + h.length;
      }
      out += escapeHtml(plainLine.slice(pos));
      return out;
    }

    // Build the list of ranges to highlight (col, end, isCurrent).
    // Sorted by ascending col (hits already arrive sorted).
    const ranges = lineHits.map((h) => ({
      from: h.column,
      to: h.column + h.length,
      isCurrent: state.currentHit !== null && state.currentHit.index === h.index,
    }));

    // For each text node, apply the ranges that intersect it. Since we
    // replace nodes as we go, we operate back to front so we don't
    // invalidate offsets of earlier nodes.
    for (let n = textNodes.length - 1; n >= 0; n--) {
      const tn = textNodes[n];
      // Find ranges that touch this node.
      const localCuts = [];
      for (const r of ranges) {
        const a = Math.max(r.from, tn.start);
        const b = Math.min(r.to, tn.end);
        if (a < b) localCuts.push({ from: a - tn.start, to: b - tn.start, isCurrent: r.isCurrent });
      }
      if (localCuts.length === 0) continue;
      // Sort by 'from' (just in case). Build the fragments.
      localCuts.sort((x, y) => x.from - y.from);
      const text = tn.node.nodeValue;
      const parent = tn.node.parentNode;
      if (!parent) continue;
      const frag = document.createDocumentFragment();
      let pos = 0;
      for (const c of localCuts) {
        if (c.from > pos) frag.appendChild(document.createTextNode(text.slice(pos, c.from)));
        const mark = document.createElement('mark');
        mark.className = c.isCurrent ? 'hit current' : 'hit';
        mark.textContent = text.slice(c.from, c.to);
        frag.appendChild(mark);
        pos = c.to;
      }
      if (pos < text.length) frag.appendChild(document.createTextNode(text.slice(pos)));
      parent.replaceChild(frag, tn.node);
    }

    return container.innerHTML;
  }

  function recomputeVirtualGeometry() {
    state.virtualHeight = state.totalLines * state.lineHeight;
    state.spacerHeight = Math.min(state.virtualHeight, MAX_SPACER_PX);
    state.scale = state.virtualHeight > 0 ? state.spacerHeight / state.virtualHeight : 1;
    spacer.style.height = state.spacerHeight + 'px';
  }

  /**
   * Tolerance (in real scrollbar pixels) to consider we're "at the
   * bottom". In compressed scrollbar mode, 1 px of scrollTop maps to
   * several virtual lines: a fast mouse scroll can land at maxScroll - 2
   * and miss the last lines. We compensate with a tolerance proportional
   * to the compression factor (at least 1 line).
   */
  function endSnapPx() {
    if (state.scale >= 1) return 1;
    // 1 virtual line = lineHeight * scale in real pixels.
    return Math.max(2, Math.ceil(state.lineHeight * state.scale));
  }

  /** real scrollTop -> virtual position (in px) in the logical space. */
  function virtualScrollTop() {
    if (state.scale >= 1) return viewport.scrollTop;
    // When at the very bottom, we must be able to reach the last line.
    const maxScroll = Math.max(0, state.spacerHeight - viewport.clientHeight);
    if (maxScroll === 0) return 0;
    const maxVirtual = Math.max(0, state.virtualHeight - viewport.clientHeight);
    // Snap to end: if we're a few px from the real max, consider we've
    // reached the virtual bottom, otherwise the ratio leaves us stuck at
    // ~13 px below the end (in compressed mode) and we miss the last lines.
    if (viewport.scrollTop >= maxScroll - endSnapPx()) return maxVirtual;
    const ratio = viewport.scrollTop / maxScroll;
    return ratio * maxVirtual;
  }

  /** Inverse: virtual position -> real scrollTop to apply. */
  function realScrollTopFromVirtual(virtual) {
    if (state.scale >= 1) return virtual;
    const maxVirtual = Math.max(1, state.virtualHeight - viewport.clientHeight);
    const maxScroll = Math.max(0, state.spacerHeight - viewport.clientHeight);
    return (virtual / maxVirtual) * maxScroll;
  }

  /** Convert any real scrollTop value -> virtual position. Pure (does not
   *  read viewport.scrollTop), so it's safe to call on a saved value. */
  function virtualFromReal(real) {
    if (state.scale >= 1) return real;
    const maxScroll = Math.max(0, state.spacerHeight - viewport.clientHeight);
    if (maxScroll === 0) return 0;
    const maxVirtual = Math.max(0, state.virtualHeight - viewport.clientHeight);
    return (real / maxScroll) * maxVirtual;
  }

  function render() {
    if (!state.totalLines) {
      rendered.innerHTML = '';
      return;
    }
    const scrollTop = viewport.scrollTop;
    const viewportH = viewport.clientHeight;
    const lh = state.lineHeight;
    const visibleCount = Math.ceil(viewportH / lh);

    // Anchor mode: line `anchorLine` must appear centered in the viewport.
    // We compute firstVisible directly from it to avoid any precision drift
    // tied to the compressed scrollbar.
    let firstVisible;
    let anchored = false;
    let atEnd = false;
    if (state.topAnchorLine >= 0 && state.topAnchorLine < state.totalLines) {
      // Hard-pinned first visible line (scrollbar arrow snap). Bypasses
      // scrollTop entirely so it works even at extreme compression where
      // scrollTop has sub-line resolution.
      const maxFirstVisible = Math.max(0, state.totalLines - visibleCount);
      firstVisible = Math.min(state.topAnchorLine, maxFirstVisible);
      if (firstVisible >= maxFirstVisible) atEnd = true;
      else anchored = true;
    } else if (state.anchorLine >= 0 && state.anchorLine < state.totalLines) {
      anchored = true;
      // Center by default, but clamped so we NEVER fall outside the file:
      // - at the top, anchor near the start => firstVisible stays at 0
      //   (the 1st line sticks to the top, no black above)
      // - at the bottom, anchor near the end => switch to atEnd mode to
      //   stick the last line to the bottom of the viewport (no black below).
      const half = Math.floor(visibleCount / 2);
      const maxFirstForCenter = Math.max(0, state.totalLines - visibleCount);
      firstVisible = Math.max(0, Math.min(maxFirstForCenter, state.anchorLine - half));
      if (firstVisible >= maxFirstForCenter && state.anchorLine > maxFirstForCenter + half) {
        anchored = false;
        atEnd = true;
      }
    } else {
      const vTop = virtualScrollTop();
      firstVisible = Math.floor(vTop / lh);
    }
    // Detect if we're (pixel-perfect) at the bottom of the scroll. Due to
    // the compressed virtual scrollbar and float rounding, vTop may
    // overflow slightly, which would render "phantom" lines below the last
    // line. We clamp firstVisible and align the last line to the bottom of
    // the viewport, like a classic editor.
    // In compressed mode, we tolerate several px of scrollTop below the
    // max (a fast scroll doesn't stop right on the final pixel).
    const maxScroll = Math.max(0, viewport.scrollHeight - viewportH);
    const isScrollBottom = !anchored && maxScroll > 0 && scrollTop >= maxScroll - endSnapPx();
    const maxFirstVisible = Math.max(0, state.totalLines - visibleCount);
    if (!anchored && (firstVisible >= maxFirstVisible || isScrollBottom)) {
      firstVisible = maxFirstVisible;
      // Only switch to bottom-aligned mode when the file is actually
      // taller than the viewport. For empty/short files (totalLines <=
      // visibleCount), there is no scrolling and the first line must
      // stay anchored to the top of the viewport — like any normal
      // text editor — instead of being pushed to the bottom.
      if (state.totalLines > visibleCount) atEnd = true;
    }
    const start = Math.max(0, firstVisible - cfg.bufferLines);
    const end = Math.min(state.totalLines, firstVisible + visibleCount + cfg.bufferLines);

    state.visibleStart = start;
    state.visibleEnd = end;

    // Load visible hits (internal debounce, no-op if already cached).
    if (state.totalHits > 0 || state.searchActive) requestVisibleHits(false);

    // Identify missing lines (skipping those already requested — during
    // fast keyboard nav at ~30 Hz, each render would otherwise re-emit
    // requestLines for lines already in flight, saturating the extension
    // queue and causing visible "…" placeholders that only resolve once
    // the user releases the key).
    const missing = [];
    for (let i = start; i < end; i++) {
      if (!state.cache.has(i) && !state.inFlight.has(i)) missing.push(i);
    }
    if (missing.length > 0) {
      // Group into contiguous ranges
      let s = missing[0], prev = missing[0];
      for (let k = 1; k <= missing.length; k++) {
        if (k === missing.length || missing[k] !== prev + 1) {
          requestRange(s, prev + 1);
          if (k < missing.length) { s = missing[k]; prev = missing[k]; }
        } else {
          prev = missing[k];
        }
      }
    }

    // Build the DOM
    const frag = document.createDocumentFragment();
    for (let i = start; i < end; i++) {
      const row = document.createElement('div');
      row.className = 'row';
      row.dataset.line = i;
      const gutter = document.createElement('span');
      gutter.className = 'gutter';
      gutter.textContent = (i + 1).toString();
      const content = document.createElement('span');
      content.className = 'content';
      const text = state.cache.get(i);
      if (text === undefined) {
        content.textContent = '…';
      } else {
        let html = highlightCached(i, text);
        // If the line has hits, replace with a highlighted version
        // (without hljs, but safe).
        if (state.hitsByLine.has(i)) {
          html = applyHitsToHtml(html, text, i);
        }
        content.innerHTML = html;
      }
      row.appendChild(gutter);
      row.appendChild(content);
      frag.appendChild(row);
    }
    rendered.innerHTML = '';
    rendered.appendChild(frag);
    // rendered is positioned absolutely in the viewport and scrolls with
    // scrollTop. We compensate to align the 1st rendered line with its
    // virtual position in the visible viewport.
    let translateY;
    if (state.topAnchorLine >= 0 && !atEnd) {
      // Top-pinned mode: place firstVisible exactly at the viewport top
      // (linesFromStartToFirst * lh below the rendered start). Bypass
      // any scrollTop alignment.
      const linesFromStartToFirst = firstVisible - start;
      translateY = scrollTop - linesFromStartToFirst * lh;
    } else if (anchored) {
      const half = Math.floor(visibleCount / 2);
      // If the anchor is in the start zone (clamped to firstVisible=0),
      // align the 1st line at the top of the viewport. Otherwise normal
      // centering.
      if (start === 0 && state.anchorLine < half) {
        translateY = scrollTop;
      } else {
        const linesAboveAnchor = state.anchorLine - start;
        const anchorYInViewport = Math.floor(viewportH / 2) - Math.floor(lh / 2);
        translateY = scrollTop + anchorYInViewport - linesAboveAnchor * lh;
      }
    } else if (atEnd) {
      // At the end of the file: align the last line (totalLines-1) to the
      // bottom of the viewport, exactly, regardless of scrollTop's fuzzy
      // position in the compressed virtual scrollbar. Avoids rendering
      // "truncated lines" beyond the end.
      const linesFromStartToLast = state.totalLines - 1 - start;
      const lastLineYInViewport = viewportH - lh;
      translateY = scrollTop + lastLineYInViewport - linesFromStartToLast * lh;
    } else if (state.scale < 1) {
      // Compressed scrollbar mode (huge file): vTop is reconstructed from
      // scrollTop * (maxVirtual / maxScroll) and inherits float-point drift
      // up to several lines. Using the precise formula
      // `start*lh - vTop + scrollTop` can leave a visible gap at the top
      // because `vTop mod lh` is not bounded to 0..lh in the presence of
      // that drift. Snap `firstVisible` to screen_y = 0 instead — no
      // sub-pixel alignment (meaningless when 1 px of scroll = many lines).
      translateY = scrollTop - cfg.bufferLines * lh;
    } else {
      const vTop = virtualScrollTop();
      translateY = start * lh - vTop + scrollTop;
    }
    rendered.style.transform = `translateY(${translateY}px)`;

    // Caret + selection overlays. Drawn last (on top of rows) so the
    // caret blink and selection highlight stay visible. O(visible).
    renderCaretAndSelection(start, end, lh);

    // Evict cache lines too far from view (simplistic LRU)
    pruneCache(start, end);
  }

  function pruneCache(start, end) {
    const KEEP = 2000;
    // keep only [start - KEEP/2, end + KEEP/2]
    const lo = Math.max(0, start - KEEP / 2);
    const hi = end + KEEP / 2;
    if (hlCache.size > KEEP) {
      for (const k of hlCache.keys()) {
        if (k < lo || k > hi) hlCache.delete(k);
      }
    }
    if (state.cache.size <= KEEP) return;
    // Always keep the caret line so insertAtCaret/deleteAtCaret never
    // hits a missing-cache fallback after the user scrolled away.
    const caretLine = state.caret ? state.caret.line : -1;
    for (const k of state.cache.keys()) {
      if (k === caretLine) continue;
      if (k < lo || k > hi) state.cache.delete(k);
    }
  }

  // Coalesce render via requestAnimationFrame: called on every batch of
  // hits arrival, guarantees at most one render per frame (~16 ms).
  let renderRaf = 0;
  function scheduleRender() {
    if (renderRaf) return;
    renderRaf = requestAnimationFrame(() => {
      renderRaf = 0;
      render();
    });
  }

  function requestRange(start, end) {
    const requestId = state.nextReqId++;
    state.pending.set(requestId, { start, end, epoch: state.viewEpoch });
    for (let i = start; i < end; i++) state.inFlight.add(i);
    vscode.postMessage({ type: 'requestLines', start, end, requestId });
  }

  /** Line numbers changed: answers still on their way back are obsolete. */
  function renumbered() {
    state.viewEpoch++;
    state.inFlight.clear();
    state.lineGuard.clear();
  }

  /** Forgets every loaded line (content or numbering changed wholesale). */
  function dropLines() {
    renumbered();
    state.cache.clear();
    clearHighlightCache();
  }

  /** `line` was just changed here: older answers must not overwrite it. */
  function touchLine(line) {
    state.lineGuard.set(line, state.nextReqId);
  }

  function adoptRev(msg) {
    if (Number.isInteger(msg.rev)) state.rev = msg.rev;
  }

  /** true when the extension had handled every edit we sent when it wrote
   *  `msg`: only then do its line count and caret describe our view. */
  function sawAllEdits(msg) {
    return Number.isInteger(msg.seen) && msg.seen === state.editsSent;
  }

  function takeTotalLines(n) {
    if (!Number.isInteger(n) || n < 0 || n === state.totalLines) return;
    state.totalLines = n;
    updateGutterWidth();
    recomputeVirtualGeometry();
  }

  /** After a save the file holds exactly what is displayed: nothing has to
   *  be redrawn. As a safety net against any drift, the lines far from the
   *  view are forgotten and the displayed ones are read again in the
   *  background (the answer never overwrites a line edited meanwhile). */
  function refreshAfterSave() {
    const lo = state.visibleStart;
    const hi = Math.min(state.totalLines, state.visibleEnd);
    for (const k of state.cache.keys()) {
      if (k < lo || k >= hi) state.cache.delete(k);
    }
    if (hi > lo) requestRange(lo, hi);
  }

  /** Keeps caret and selection inside the file after it got shorter. */
  function clampCaretToFile() {
    if (state.totalLines === 0) {
      state.caret = null;
      state.selAnchor = null;
      return;
    }
    if (state.caret && state.caret.line >= state.totalLines) {
      state.caret = { line: state.totalLines - 1, col: 0 };
    }
    if (state.selAnchor && state.selAnchor.line >= state.totalLines) state.selAnchor = null;
  }

  // ---- Edition -----------------------------------------------------------
  // Direct keystroke model. The custom caret IS the edit cursor. Every
  // keystroke (printable, Backspace, Delete) is intercepted at the
  // document level, applied to `state.cache.get(line)` synchronously,
  // then mirrored to the extension via a single `edit` postMessage.
  // No contentEditable, no native focus juggling, no per-row mode flag.
  // The whole file is "always editable" by virtue of the caret existing.

  /** Sends an `editRange` to the extension. Used for any change that may
   *  alter the line count (Enter, multi-line delete, line join, paste of
   *  text containing \n). The extension answers with `editRangeApplied`
   *  which sets the new totalLines and the post-edit caret position.
   *  We optimistically also update the local cache so the webview shows
   *  the change before the round-trip lands. */
  function postEditRange(fromLine, fromCol, toLine, toCol, replacement) {
    if (!state.indexReady || state.replaceLocked) return false;
    // A previous range edit is still waiting for the extension's answer:
    // the lines shown here are not the current ones, so an edit computed
    // from them would be wrong. Swallow the keystroke.
    if (state.rangeReplyWanted) return true;
    const requestId = state.nextReqId++;
    // Optimistic local apply: rebuild the affected lines so the user sees
    // the change immediately. The extension is the source of truth — its
    // response refreshes the cache and the caret with authoritative data.
    const fromText = state.cache.get(fromLine);
    const toText = (fromLine === toLine) ? fromText : state.cache.get(toLine);
    const optimistic = fromText !== undefined && toText !== undefined;
    if (optimistic) {
      // Requests already on their way back were numbered before this edit.
      renumbered();
      const before = fromText.slice(0, Math.min(fromCol, fromText.length));
      const after = toText.slice(Math.min(toCol, toText.length));
      const newLines = (before + replacement + after).split('\n');
      // Wipe the entire affected span from the cache; the next render
      // will re-fetch the visible window from the extension.
      const oldSpan = toLine - fromLine + 1;
      const delta = newLines.length - oldSpan;
      // Shift cached lines AFTER the affected span by `delta`.
      if (delta !== 0) {
        // Walk in the right order to avoid clobbering: shift down (delta<0)
        // means moving line k -> k+delta (k decreasing => start from low).
        // Shift up (delta>0) means moving k -> k+delta (start from high).
        const entries = Array.from(state.cache.entries());
        const newCache = new Map();
        for (const [k, v] of entries) {
          if (k <= fromLine) newCache.set(k, v);
          else if (k > toLine) newCache.set(k + delta, v);
          // lines in (fromLine, toLine] are dropped — they'll be filled by newLines below.
        }
        state.cache = newCache;
      }
      // Apply the new lines into the cache.
      for (let i = 0; i < newLines.length; i++) {
        state.cache.set(fromLine + i, newLines[i]);
      }
      state.totalLines += delta;
      // Invalidate hit cache: line indices have shifted.
      if (delta !== 0) {
        state.hitsByLine.clear();
        state.cachedFrom = -1;
        state.cachedTo = -1;
      }
      recomputeVirtualGeometry();
      // Place the caret at the end of the replacement.
      const lastIdx = newLines.length - 1;
      const caretCol = newLines[lastIdx].length - after.length;
      setCaret({ line: fromLine + lastIdx, col: caretCol }, false, false, false);
    } else {
      // The lines at the ends of the range are not loaded, so the result
      // cannot be shown yet: the answer (`editRangeApplied`) will reload
      // the view and place the caret.
      state.rangeReplyWanted = requestId;
    }
    setDirty(true);
    state.editsSent++;
    vscode.postMessage({
      type: 'editRange',
      fromLine, fromCol, toLine, toCol, replacement,
      requestId,
      rev: state.rev,
      // What the edit was computed from: the extension checks it.
      expectFrom: optimistic ? fromText : undefined,
      expectTo: optimistic && toLine !== fromLine ? toText : undefined,
    });
    return true;
  }

  /** Returns the active selection as a normalized {fromLine,fromCol,toLine,toCol},
   *  or null if there's no caret or the selection is empty. */
  function normalizedSelection() {
    if (!state.caret) return null;
    const a = state.selAnchor;
    const b = state.caret;
    if (!a || (a.line === b.line && a.col === b.col)) return null;
    if (a.line < b.line || (a.line === b.line && a.col < b.col)) {
      return { fromLine: a.line, fromCol: a.col, toLine: b.line, toCol: b.col };
    }
    return { fromLine: b.line, fromCol: b.col, toLine: a.line, toCol: a.col };
  }

  /** Inserts `text` at the caret position. If `text` contains \n, the line
   *  count grows. Replaces the active selection first. */
  function insertAtCaret(text) {
    if (!state.indexReady || state.replaceLocked || !state.caret) return false;
    if (state.rangeReplyWanted) return true; // view not up to date yet
    const sel = normalizedSelection();
    if (sel || text.indexOf('\n') !== -1) {
      // Multi-line path: route through editRange for line-count-aware handling.
      const from = sel
        ? { line: sel.fromLine, col: sel.fromCol }
        : { line: state.caret.line, col: state.caret.col };
      const to = sel
        ? { line: sel.toLine, col: sel.toCol }
        : { line: state.caret.line, col: state.caret.col };
      return postEditRange(from.line, from.col, to.line, to.col, text);
    }
    // Single-line single-char fast path: legacy `edit` message.
    const line = state.caret.line;
    const cur = state.cache.get(line);
    if (cur === undefined) {
      requestRange(line, line + 1);
      return false;
    }
    // The caret may have been put "at the end" of this line before its
    // text was known.
    const col = Math.min(state.caret.col, cur.length);
    const newText = cur.slice(0, col) + text + cur.slice(col);
    state.cache.set(line, newText);
    touchLine(line);
    state.editsSent++;
    vscode.postMessage({ type: 'edit', line, content: newText, prev: cur, rev: state.rev });
    setDirty(true);
    setCaret({ line, col: col + text.length }, false, false, false);
    return true;
  }

  /** Re-render the highlighted content of a single visible row, in place,
   *  without rebuilding the whole virtual window. */
  function repaintLine(line) {
    const row = rendered.querySelector('[data-line="' + line + '"]');
    if (!row) return;
    const content = row.querySelector('.content');
    if (!content) return;
    const text = state.cache.get(line);
    if (text === undefined) return;
    let html = highlight(text);
    if (state.hitsByLine.has(line)) html = applyHitsToHtml(html, text, line);
    content.innerHTML = html;
  }

  // ---- Search ------------------------------------------------------------
  function openSearch(withReplace) {
    searchBar.classList.remove('hidden');
    if (withReplace) replaceRow.classList.remove('hidden');
    searchInput.focus();
    searchInput.select();
  }
  function closeSearch() {
    searchBar.classList.add('hidden');
    replaceRow.classList.add('hidden');
    resetSearchState();
    searchCount.textContent = '';
    setSearchProgress(null);
    vscode.postMessage({ type: 'cancelSearch' });
    render();
    viewport.focus();
  }

  // ---- Go to Line (Ctrl+G) -----------------------------------------------
  // Mirrors VS Code's built-in "Go to Line / Column…" command. Accepts a
  // 1-based line number, optionally followed by `:col` (1-based column).
  // The caret jumps to that exact position and the viewport is centered
  // on the target line via the existing `jumpToLine()` (anchorLine model).
  function openGoto() {
    if (!state.indexReady) return;
    gotoBar.classList.remove('hidden');
    gotoInput.value = state.caret ? String(state.caret.line + 1) : '';
    gotoInput.placeholder = `Go to line (1 - ${state.totalLines.toLocaleString()})`;
    gotoHint.textContent = '';
    gotoInput.focus();
    gotoInput.select();
  }
  function closeGoto() {
    gotoBar.classList.add('hidden');
    gotoHint.textContent = '';
    viewport.focus();
  }
  function applyGoto() {
    const raw = gotoInput.value.trim();
    if (!raw) return;
    // Accept "123" or "123:45" (line:column, both 1-based).
    const m = /^(\d+)(?::(\d+))?$/.exec(raw);
    if (!m) {
      gotoHint.textContent = 'invalid';
      return;
    }
    const line = Math.max(0, Math.min(state.totalLines - 1, parseInt(m[1], 10) - 1));
    const col = m[2] ? Math.max(0, parseInt(m[2], 10) - 1) : 0;
    closeGoto();
    // jumpToLine centers the line in the viewport via the anchored mode
    // (precision-safe even at extreme compression). Then we move the
    // caret without scrolling so it lands exactly on the requested
    // {line, col} without re-aligning the viewport.
    jumpToLine(line);
    setCaret({ line, col }, false, false, false);
  }

  /** Resets the local search state (not the bar). */
  function resetSearchState() {
    state.totalHits = 0;
    state.hitsTruncated = false;
    state.currentHit = null;
    state.currentHitIndex = -1;
    state.hitsByLine.clear();
    state.cachedFrom = -1;
    state.cachedTo = -1;
    state.searchActive = false;
  }

  function runReplaceAll() {
    const query = searchInput.value;
    if (!query) return;
    if (replaceAllBtn.disabled) return;
    const replacement = replaceInput.value;
    const payload = {
      query, replacement,
      isRegex: reCheck.checked,
      caseSensitive: csCheck.checked,
      wholeWord: wwCheck.checked,
    };
    if (!state.indexReady) {
      // Queue: we'll execute it automatically when indexing finishes.
      state.pendingReplace = payload;
      replaceProgress.textContent = 'Waiting for indexing…';
      return;
    }
    askReplace(payload);
  }

  /** Asks the extension to run a Replace All. It always shows its native
   *  confirmation first (window.confirm() is disabled in webviews); editing
   *  gets locked when the first `replaceProgress` arrives. */
  function askReplace(payload) {
    replaceAllBtn.disabled = true;
    replaceProgress.textContent = 'Confirming…';
    vscode.postMessage({ type: 'confirmReplaceAll', ...payload });
  }

  /**
   * Toggles the editing lock during a Replace All.
   * Shows an info banner at the top and blocks editing.
   */
  function setReplaceLock(locked) {
    state.replaceLocked = locked;
    document.body.classList.toggle('replace-locked', locked);
  }

  function runSearch() {
    resetSearchState();
    if (!searchInput.value) {
      searchCount.textContent = '';
      setSearchProgress(null);
      state.pendingSearch = false;
      render();
      return;
    }
    if (!state.indexReady) {
      // Queue until the 'ready' message is received. This avoids any
      // inconsistency if numbering/totalLines change before indexing
      // finishes.
      state.pendingSearch = true;
      searchCount.textContent = 'Waiting for indexing…';
      setSearchProgress(null);
      return;
    }
    state.pendingSearch = false;
    state.searchActive = true;
    searchCount.textContent = '…';
    setSearchProgress(0);
    state.searchReqId = state.nextReqId++;
    vscode.postMessage({
      type: 'search',
      requestId: state.searchReqId,
      query: searchInput.value,
      isRegex: reCheck.checked,
      caseSensitive: csCheck.checked,
      wholeWord: wwCheck.checked,
    });
  }

  /** Asks the extension for hits in the visible line range. */
  function requestVisibleHits(immediate) {
    if (!state.searchActive && state.totalHits === 0) return;
    const PAD = 100;
    const from = Math.max(0, state.visibleStart - PAD);
    const to = Math.min(state.totalLines - 1, state.visibleEnd + PAD);
    // If the requested range is already within the cache, nothing to do.
    if (state.cachedFrom <= from && to <= state.cachedTo) return;
    if (state.rangeReqDebounce) clearTimeout(state.rangeReqDebounce);
    const fire = () => {
      state.rangeReqId = state.nextReqId++;
      vscode.postMessage({ type: 'queryHitsRange', requestId: state.rangeReqId, lineFrom: from, lineTo: to });
    };
    if (immediate) fire(); else state.rangeReqDebounce = setTimeout(fire, 60);
  }

  /** Navigation: direction = 'next'|'prev'|'first'|'last'|'index'. */
  function navigateHit(direction, currentIndex) {
    if (state.totalHits === 0) return;
    state.navReqId = state.nextReqId++;
    vscode.postMessage({
      type: 'queryHitNav',
      requestId: state.navReqId,
      direction,
      currentIndex: currentIndex !== undefined ? currentIndex : state.currentHitIndex,
    });
  }

  function gotoHit(idx) {
    navigateHit('index', idx);
  }

  /**
   * Jumps to a precise line: adjusts scrollTop (best effort given the
   * compressed virtual scrollbar) AND sets an anchorLine so render() shows
   * exactly that line, with no precision drift.
   */
  function jumpToLine(line) {
    state.anchorLine = line;
    state.topAnchorLine = -1;
    const virtualTarget = Math.max(0, line * state.lineHeight - viewport.clientHeight / 2);
    state.programmaticScroll = true;
    viewport.scrollTop = Math.max(0, realScrollTopFromVirtual(virtualTarget));
    // In case the browser doesn't fire 'scroll' (already at the same
    // position), render explicitly.
    render();
    // The previous programmatic 'scroll' will arrive asynchronously: we
    // release the flag on the next tick, after it's processed.
    setTimeout(() => { state.programmaticScroll = false; }, 0);
  }

  // ---- Caret + selection -------------------------------------------------
  // Custom text-editor caret (vertical bar + arrow navigation + selection)
  // on top of the virtualized line view. Editing is handled entirely by
  // the custom caret model: every keystroke is intercepted at the document
  // level and applied to state.cache. No contentEditable, no native
  // browser editing — the caret IS the editor.
  //
  // Memory: caret = { line, col }, selAnchor = { line, col } | null.
  // Rendering = 1 absolutely-positioned div for the caret + ≤ visibleCount
  // sel-line divs (one rectangle per visible selected line). Both are
  // appended inside #rendered so they share the same translateY transform
  // and stay aligned during scroll.

  /** Returns the cached length of `line` if known, else null. */
  function cachedLineLength(line) {
    const text = state.cache.get(line);
    return text === undefined ? null : text.length;
  }

  /** Clamps a {line, col} to the file bounds and the line length when known. */
  function clampPos(p) {
    let line = Math.max(0, Math.min(state.totalLines - 1, p.line));
    let col = Math.max(0, p.col);
    const len = cachedLineLength(line);
    if (len !== null) col = Math.min(col, len);
    return { line, col };
  }

  /**
   * Sets the caret. extend=true keeps/initializes selAnchor; otherwise
   * collapses the selection. keepPrefer=true preserves preferCol (for
   * vertical motions). Schedules a render and ensures the caret is in
   * view.
   */
  function setCaret(pos, extend, keepPrefer, scrollIntoView) {
    if (state.totalLines === 0) return;
    pos = clampPos(pos);
    if (extend) {
      if (state.selAnchor == null) {
        state.selAnchor = state.caret
          ? { line: state.caret.line, col: state.caret.col }
          : { line: pos.line, col: pos.col };
      }
    } else {
      state.selAnchor = null;
    }
    state.caret = pos;
    if (!keepPrefer) state.preferCol = pos.col;
    // Only scroll the viewport for keyboard moves. Mouse clicks set the
    // caret to a position that is already on screen by definition; the
    // viewport must NOT shift to "re-center" on it.
    if (scrollIntoView) ensureCaretVisible();
    scheduleRender();
  }

  /**
   * Scrolls so the caret line sits inside the visible viewport (the
   * actual visible window, NOT including the off-screen buffer rows).
   * `state.visibleStart` includes `cfg.bufferLines` lines above the
   * viewport top — using it directly here would mark half the viewport
   * as "out of view" and trigger spurious scrolls on every click in the
   * lower half.
   */
  function ensureCaretVisible() {
    if (!state.caret) return;
    const lh = state.lineHeight;
    const visibleCount = Math.max(1, Math.floor(viewport.clientHeight / lh));
    const firstFully = state.visibleStart + cfg.bufferLines;
    const lastFully = firstFully + visibleCount - 1;
    const cl = state.caret.line;
    let target = null;
    if (cl < firstFully) {
      target = cl * lh;
    } else if (cl > lastFully) {
      target = (cl - visibleCount + 1) * lh;
    }
    if (target !== null) {
      state.programmaticScroll = true;
      state.anchorLine = -1;
      viewport.scrollTop = Math.max(0, realScrollTopFromVirtual(target));
      setTimeout(() => { state.programmaticScroll = false; }, 0);
    }
  }

  /** Moves the caret vertically by `delta` lines, preserving preferCol. */
  function moveCaretLine(delta, extend) {
    if (!state.caret) state.caret = { line: 0, col: 0 };
    const line = Math.max(0, Math.min(state.totalLines - 1, state.caret.line + delta));
    let col = state.preferCol;
    const len = cachedLineLength(line);
    if (len !== null) col = Math.min(col, len);
    setCaret({ line, col }, extend, /*keepPrefer*/ true, /*scrollIntoView*/ true);
  }

  /** Moves the caret horizontally by `delta` chars, wrapping across lines. */
  function moveCaretChar(delta, extend) {
    if (!state.caret) state.caret = { line: 0, col: 0 };
    let { line, col } = state.caret;
    col += delta;
    if (col < 0) {
      if (line > 0) {
        line--;
        const len = cachedLineLength(line);
        col = len !== null ? len : 0;
      } else {
        col = 0;
      }
    } else {
      const len = cachedLineLength(line);
      if (len !== null && col > len) {
        if (line < state.totalLines - 1) { line++; col = 0; }
        else col = len;
      }
    }
    setCaret({ line, col }, extend, /*keepPrefer*/ false, /*scrollIntoView*/ true);
  }

  /**
   * Local-edit helper used by Backspace/Delete. Routes multi-line cases
   * (selection spanning lines, Backspace at column 0, Delete at end of
   * line) through `editRange` so the line count actually changes —
   * matching VS Code's behavior. Single-char single-line deletions still
   * use the legacy `edit` message (faster, no round-trip needed).
   *
   * Returns `true` if the keystroke was consumed (caller should
   * `preventDefault`), `false` if we have nothing safe to do (no caret,
   * needed line not in cache, locked).
   */
  function deleteAtCaret(direction) {
    if (state.replaceLocked || !state.indexReady) return false;
    if (!state.caret) return false;
    if (state.rangeReplyWanted) return true; // view not up to date yet

    const sel = normalizedSelection();
    if (sel) {
      // Selection: replace by empty string. Single-line or multi-line,
      // editRange handles both uniformly.
      return postEditRange(sel.fromLine, sel.fromCol, sel.toLine, sel.toCol, '');
    }

    const line = state.caret.line;
    const text = state.cache.get(line);
    if (text === undefined) {
      requestRange(line, line + 1);
      return true; // consume — try again once the line lands
    }
    // The caret may have been put "at the end" of this line before its
    // text was known.
    const col = Math.min(state.caret.col, text.length);

    if (direction === 'back') {
      if (col === 0) {
        // Backspace at start of line: merge with the previous line.
        if (line === 0) return true; // already at top, no-op
        const prevText = state.cache.get(line - 1);
        if (prevText === undefined) {
          requestRange(line - 1, line);
          return true;
        }
        return postEditRange(line - 1, prevText.length, line, 0, '');
      }
      // Single-char back delete on the caret line.
      const newText = text.slice(0, col - 1) + text.slice(col);
      state.cache.set(line, newText);
      touchLine(line);
      state.editsSent++;
      vscode.postMessage({ type: 'edit', line, content: newText, prev: text, rev: state.rev });
      setDirty(true);
      setCaret({ line, col: col - 1 }, false, false, false);
    } else {
      if (col >= text.length) {
        // Delete at end of line: merge with the next line.
        if (line >= state.totalLines - 1) return true;
        const nextText = state.cache.get(line + 1);
        if (nextText === undefined) {
          requestRange(line + 1, line + 2);
          return true;
        }
        return postEditRange(line, col, line + 1, 0, '');
      }
      const newText = text.slice(0, col) + text.slice(col + 1);
      state.cache.set(line, newText);
      touchLine(line);
      state.editsSent++;
      vscode.postMessage({ type: 'edit', line, content: newText, prev: text, rev: state.rev });
      setDirty(true);
      scheduleRender();
    }
    return true;
  }

  /**
   * Maps a mouse event to a {line, col} position. Robust against any
   * float drift in `state.lineHeight` accumulating over thousands of
   * scrolled lines: instead of computing `floor(y / lineHeight)`, we ask
   * the browser which `.row` is under the pointer and read its
   * `data-line` directly. The column uses the real `.content` rect so
   * gutter/padding offsets are reflected exactly. Falls back to null
   * when the click lands outside any rendered row.
   *
   * `elementFromPoint` performs an O(log n) hit-test on the rendered DOM
   * (~50 rows). Caret/selection overlays are pointer-events:none, so
   * they're transparent to this lookup.
   */
  function posFromEvent(e) {
    if (!state.totalLines || !state.lineHeight) return null;
    const lh = state.lineHeight;
    const cw = state.charWidth || 8;
    const offset = contentLeftOffset();

    // Build a map from on-screen Y range to data-line, using the actual
    // rendered rows. This works even when the pointer hovers above a
    // pointer-events:none overlay (.caret / .sel-line) or sits in the
    // gutter — we don't depend on `elementFromPoint('.row')`.
    const vRect = viewport.getBoundingClientRect();
    const rRect = rendered.getBoundingClientRect();
    let line = -1;
    if (e.clientY >= rRect.top && e.clientY < rRect.bottom) {
      // Inside the rendered window: map relative Y to a row.
      const yInRendered = e.clientY - rRect.top;
      const idx = Math.floor(yInRendered / lh);
      const rows = rendered.querySelectorAll('.row');
      if (idx >= 0 && idx < rows.length) {
        const dl = parseInt(rows[idx].dataset.line, 10);
        if (!Number.isNaN(dl)) line = dl;
      }
    }
    if (line < 0) {
      // Pointer outside the rendered window (drag overshoot above/below):
      // extrapolate from the first/last visible line.
      const above = e.clientY < rRect.top;
      const rows = rendered.querySelectorAll('.row');
      if (rows.length === 0) return null;
      const firstLine = parseInt(rows[0].dataset.line, 10);
      const lastLine = parseInt(rows[rows.length - 1].dataset.line, 10);
      if (Number.isNaN(firstLine) || Number.isNaN(lastLine)) return null;
      if (above) {
        const linesAbove = Math.ceil((rRect.top - e.clientY) / lh);
        line = Math.max(0, firstLine - linesAbove);
      } else {
        const linesBelow = Math.ceil((e.clientY - rRect.bottom) / lh);
        line = Math.min(state.totalLines - 1, lastLine + linesBelow);
      }
    }
    line = Math.max(0, Math.min(state.totalLines - 1, line));

    // Column from clientX, using the global content offset (gutter +
    // padding). Robust even when the row in question isn't currently
    // rendered.
    const xInViewport = e.clientX - vRect.left;
    let col = Math.max(0, Math.round((xInViewport - offset) / cw));
    const len = cachedLineLength(line);
    if (len !== null) col = Math.min(col, len);
    return { line, col };
  }

  /**
   * Renders the caret bar and the selection rectangles inside #rendered.
   * Coordinates are relative to #rendered (which already has the
   * translateY of the visible window applied by the parent render()).
   */
  function renderCaretAndSelection(start, end, lh) {
    // Wipe any previous overlay nodes (they live as siblings of .row).
    for (const el of rendered.querySelectorAll('.caret, .sel-line')) el.remove();
    if (!state.caret) return;
    const offset = contentLeftOffset();
    const cw = state.charWidth || 8;

    // Build line → row lookup so we can read each row's actual offsetTop
    // (pixel-rounded by the browser) instead of computing
    // `(line - start) * lh` which drifts when `lineHeight` is fractional.
    // O(visibleCount) ≈ ≤ 60 entries.
    const rowMap = new Map();
    for (const r of rendered.querySelectorAll('.row')) {
      rowMap.set(parseInt(r.dataset.line, 10), r);
    }
    const yOf = (line) => {
      const r = rowMap.get(line);
      return r ? r.offsetTop : (line - start) * lh;
    };
    const hOf = (line) => {
      const r = rowMap.get(line);
      return r ? r.offsetHeight : lh;
    };

    // Selection: at most one rectangle per visible selected line.
    if (state.selAnchor) {
      let a = state.selAnchor, b = state.caret;
      if (a.line > b.line || (a.line === b.line && a.col > b.col)) {
        const tmp = a; a = b; b = tmp;
      }
      const visStart = Math.max(start, a.line);
      const visEnd = Math.min(end - 1, b.line);
      const frag = document.createDocumentFragment();
      for (let l = visStart; l <= visEnd; l++) {
        const fromCol = (l === a.line) ? a.col : 0;
        let toCol;
        if (l === b.line) {
          toCol = b.col;
        } else {
          const len = cachedLineLength(l);
          toCol = (len !== null ? len : 0) + 2; // +2 chars to hint the line break is selected
        }
        if (toCol <= fromCol && l !== b.line) continue;
        const div = document.createElement('div');
        div.className = 'sel-line';
        div.style.left = (offset + fromCol * cw) + 'px';
        div.style.width = Math.max(2, (toCol - fromCol) * cw) + 'px';
        div.style.top = yOf(l) + 'px';
        div.style.height = hOf(l) + 'px';
        frag.appendChild(div);
      }
      rendered.appendChild(frag);
    }

    // Caret: only when the head line is in the rendered window.
    const cl = state.caret.line;
    if (cl >= start && cl < end) {
      const cEl = document.createElement('div');
      cEl.className = 'caret';
      cEl.style.left = (offset + state.caret.col * cw) + 'px';
      cEl.style.top = yOf(cl) + 'px';
      cEl.style.height = hOf(cl) + 'px';
      rendered.appendChild(cEl);
    }
  }

  // ---- Mouse drag-select with line-by-line auto-scroll -------------------
  function startAutoScroll(dir) {
    if (state.autoScrollTimer && state.autoScrollDir === dir) return;
    stopAutoScroll();
    state.autoScrollDir = dir;
    // 1 line per ~50 ms = 20 lines/sec. Predictable & precise, matching
    // the user's request for "ligne par ligne".
    state.autoScrollTimer = setInterval(() => {
      if (!state.dragSelecting) { stopAutoScroll(); return; }
      const lh = state.lineHeight;
      state.programmaticScroll = true;
      state.anchorLine = -1;
      viewport.scrollTop = Math.max(0, viewport.scrollTop + state.autoScrollDir * lh);
      setTimeout(() => { state.programmaticScroll = false; }, 0);
      // Extend selection by 1 line in the scroll direction, keeping
      // preferCol (so a diagonal drag keeps the column intent).
      let line = (state.caret ? state.caret.line : 0) + state.autoScrollDir;
      line = Math.max(0, Math.min(state.totalLines - 1, line));
      let col = state.preferCol;
      const len = cachedLineLength(line);
      if (len !== null) col = Math.min(col, len);
      setCaret({ line, col }, true, true, false);
    }, 50);
  }
  function stopAutoScroll() {
    if (state.autoScrollTimer) {
      clearInterval(state.autoScrollTimer);
      state.autoScrollTimer = 0;
      state.autoScrollDir = 0;
    }
  }

  // ---- Events ------------------------------------------------------------
  // Scrollbar arrow snap: clicking the native ▲ / ▼ buttons scrolls
  // ~40 real px on Chromium. In a compressed huge file, 1 real px maps
  // to many virtual lines, so 40 px = hundreds. We detect such a small
  // user scroll (no recent wheel/key) and snap to ±1 virtual line via
  // `realScrollTopFromVirtual()`, regardless of the compression scale.
  // The caret is NOT touched.
  //
  // The browser fires a *new* scroll event for our own programmatic
  // re-positioning. We can't predict its delivery time vs. setTimeout(0)
  // — on some Chromium builds the scroll event lands BEFORE the timeout,
  // re-entering the snap branch and bouncing back to the original
  // position. We avoid this by recording a snap timestamp and ignoring
  // any scroll within ~80 ms of the last snap (longer than one rAF, but
  // shorter than the browser's scrollbar autorepeat ~100-150 ms — so
  // hold-to-scroll still ticks line by line).
  let lastSnapAt = 0;
  viewport.addEventListener('scroll', () => {
    const now = performance.now();
    if (state.programmaticScroll || now - lastSnapAt < 80) {
      state.lastScrollTop = viewport.scrollTop;
      render();
      return;
    }
    const delta = viewport.scrollTop - state.lastScrollTop;
    const lh = state.lineHeight || 18;
    if (delta !== 0) {
      const sinceWheel = now - state.lastWheelAt;
      const sinceKey = now - state.lastKeyScrollAt;
      const small = Math.abs(delta) > 0 && Math.abs(delta) < 60;
      if (small && sinceWheel > 80 && sinceKey > 80) {
        const dir = delta > 0 ? 1 : -1;
        // We compute the new "first visible line" relative to the line
        // currently at the top — NOT to where the browser jumped to.
        // The browser arrow click jumps ~40 real px, which in compressed
        // mode (huge files) maps to dozens or hundreds of virtual lines.
        // We override that by hard-pinning the new first-visible line
        // via `state.topAnchorLine`, which bypasses scrollTop math
        // entirely (writing scrollTop wouldn't even register a change in
        // sub-pixel-per-line compressed mode).
        const lineHeight = state.lineHeight || 18;
        const visibleCount = Math.max(1, Math.floor(viewport.clientHeight / lineHeight));
        const maxFirstVisible = Math.max(0, state.totalLines - visibleCount);
        // Base = the line currently displayed at the top of the viewport
        // BEFORE the browser jumped. If a previous snap is still active,
        // we step from there; otherwise from the rendered visible start.
        const baseLine = state.topAnchorLine >= 0
          ? state.topAnchorLine
          : (state.visibleStart + cfg.bufferLines);
        const newTopLine = Math.max(0, Math.min(maxFirstVisible, baseLine + dir));
        state.topAnchorLine = newTopLine;
        lastSnapAt = now;
        // Park scrollTop somewhere consistent so future small-delta
        // detection still works for the next click. Don't go to the very
        // edges (would pin atEnd / start prematurely).
        const target = realScrollTopFromVirtual(newTopLine * lineHeight);
        viewport.scrollTop = target;
        state.lastScrollTop = viewport.scrollTop;
        render();
        return;
      }
    }
    state.lastScrollTop = viewport.scrollTop;
    state.anchorLine = -1;
    render();
  });
  viewport.addEventListener('wheel', () => {
    state.lastWheelAt = performance.now();
    state.topAnchorLine = -1;
  }, { passive: true });
  window.addEventListener('resize', () => { contentLeft = -1; recomputeVirtualGeometry(); render(); });

  // ---- Mouse / pointer: click places caret, drag selects, dbl-click edits
  // We deliberately do NOT use `setPointerCapture`: in the VS Code webview
  // iframe (especially on Windows), capture drops silently as soon as the
  // pointer crosses a sub-pixel boundary, freezing the selection on the
  // initial line — the exact "selection ne se fait que sur une seule
  // ligne" bug. Instead, we mount the move/up listeners directly on
  // `window` (capture-phase) so they fire for ANY pointer movement
  // anywhere in the document, even outside the viewport. The viewport
  // only owns `pointerdown` to start the drag.
  function handleDragMove(e) {
    if (!state.dragSelecting) return;
    if (state.dragPointerId !== -1 && e.pointerId !== state.dragPointerId) return;
    state.lastMouseClientX = e.clientX;
    clearNativeSelection();
    const r = viewport.getBoundingClientRect();
    if (e.clientY < r.top + 4) {
      startAutoScroll(-1);
    } else if (e.clientY > r.bottom - 4) {
      startAutoScroll(+1);
    } else {
      stopAutoScroll();
      const pos = posFromEvent(e);
      if (pos) setCaret(pos, true, false, false);
    }
  }
  const endDrag = (e) => {
    if (!state.dragSelecting) return;
    if (e && state.dragPointerId !== -1 && e.pointerId !== state.dragPointerId) return;
    state.dragSelecting = false;
    state.dragPointerId = -1;
    stopAutoScroll();
    clearNativeSelection();
  };
  viewport.addEventListener('pointerdown', (e) => {
    if (state.replaceLocked) return;
    if (e.button !== 0) return;
    if (e.pointerType === 'mouse' && e.buttons !== 1) return;
    // Ignore clicks on the scrollbar (right of viewport content).
    if (e.clientX > viewport.getBoundingClientRect().right - 16) return;
    const pos = posFromEvent(e);
    if (!pos) return;
    setCaret(pos, e.shiftKey, false, false);
    if (!e.shiftKey) {
      state.dragSelecting = true;
      state.dragPointerId = e.pointerId;
    }
    viewport.focus();
    clearNativeSelection();
    e.preventDefault();
  });
  // Listen at window level only — no setPointerCapture, no viewport-level
  // duplicates. This keeps the drag alive even when the pointer races
  // outside the viewport / rendered window (auto-scroll edges).
  window.addEventListener('pointermove', handleDragMove);
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  window.addEventListener('blur', () => endDrag(null));

  // Double-click: select the word under the cursor.
  rendered.addEventListener('dblclick', (e) => {
    if (state.replaceLocked) return;
    const pos = posFromEvent(e);
    if (!pos) return;
    const text = state.cache.get(pos.line);
    if (text === undefined) return;
    // Find word boundaries around the click position.
    const wordRe = /\w/;
    let start = pos.col, end = pos.col;
    while (start > 0 && wordRe.test(text[start - 1])) start--;
    while (end < text.length && wordRe.test(text[end])) end++;
    if (start === end) return; // clicked on non-word character
    state.selAnchor = { line: pos.line, col: start };
    setCaret({ line: pos.line, col: end }, true, false, false);
    clearNativeSelection();
    e.preventDefault();
  });

  saveBtn.addEventListener('click', () => {
    vscode.postMessage({ type: 'save' });
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'F' || e.key === 'f' || e.key === 'H' || e.key === 'h')) {
      // Ctrl+Shift+F (and Ctrl+Shift+H): open the bar with the replace
      // panel expanded, like VS Code's "Find & Replace".
      e.preventDefault();
      openSearch(true);
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'h' || e.key === 'H')) {
      e.preventDefault();
      openSearch(true);
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) {
      e.preventDefault();
      openSearch(false);
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'g' || e.key === 'G')) {
      // Ctrl+G — Go to Line, like VS Code.
      e.preventDefault();
      openGoto();
    } else if ((e.ctrlKey || e.metaKey) && e.key === 's') {
      e.preventDefault();
      vscode.postMessage({ type: 'save' });
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) {
      // Ctrl+A — Select All. Skip when focus is in a search/replace input.
      const ae = document.activeElement;
      if (ae && (ae === searchInput || ae === replaceInput ||
                 ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) return;
      if (!state.indexReady || state.totalLines === 0) return;
      e.preventDefault();
      const last = state.totalLines - 1;
      const lastLen = cachedLineLength(last);
      state.selAnchor = { line: 0, col: 0 };
      setCaret({ line: last, col: lastLen !== null ? lastLen : 1e9 }, true, false, false);
      clearNativeSelection();
    } else if (e.key === 'Escape' && !searchBar.classList.contains('hidden')) {
      closeSearch();
    } else if (e.key === 'Escape' && !gotoBar.classList.contains('hidden')) {
      closeGoto();
    } else {
      handleNavKey(e);
    }
  });

  /**
   * Caret/scroll keyboard navigation. Handles Up/Down/Left/Right,
   * PageUp/PageDown, Home/End, with Shift to extend selection and Ctrl
   * to jump to file boundaries. Skipped when an input is focused so
   * it never steals focus from the search bar. Printable keystrokes
   * insert at the caret; Backspace/Delete remove at the caret.
   */
  function handleNavKey(e) {
    if (!state.indexReady) return;
    const ae = document.activeElement;
    if (ae) {
      if (ae === searchInput || ae === replaceInput) return;
      const tag = ae.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    }
    state.lastKeyScrollAt = performance.now();
    state.topAnchorLine = -1;
    const lh = state.lineHeight || 18;
    const visibleCount = Math.max(1, Math.floor(viewport.clientHeight / lh) - 1);
    const ext = e.shiftKey;
    const ctrl = e.ctrlKey || e.metaKey;
    if (!state.caret) state.caret = { line: state.visibleStart, col: 0 };
    let handled = true;
    switch (e.key) {
      case 'ArrowDown': moveCaretLine(+1, ext); break;
      case 'ArrowUp': moveCaretLine(-1, ext); break;
      case 'ArrowLeft': moveCaretChar(-1, ext); break;
      case 'ArrowRight': moveCaretChar(+1, ext); break;
      case 'PageDown': moveCaretLine(+visibleCount, ext); break;
      case 'PageUp': moveCaretLine(-visibleCount, ext); break;
      case 'Home':
        if (ctrl) setCaret({ line: 0, col: 0 }, ext, false, true);
        else setCaret({ line: state.caret.line, col: 0 }, ext, false, true);
        break;
      case 'End': {
        const targetLine = ctrl ? state.totalLines - 1 : state.caret.line;
        const len = cachedLineLength(targetLine);
        setCaret({ line: targetLine, col: len !== null ? len : 1e9 }, ext, false, true);
        break;
      }
      case 'F2':
        // F2 was a contentEditable hook in the original design; editing
        // is always on now, leave unhandled so it doesn't insert anything.
        handled = false;
        break;
      case 'Enter':
        // Enter inserts a newline at the caret (replacing the selection
        // first if any), matching VS Code. Routes through editRange so
        // the line count actually grows.
        if (insertAtCaret('\n')) break;
        handled = false;
        break;
      case 'Backspace':
        if (!deleteAtCaret('back')) handled = false;
        break;
      case 'Delete':
        if (!deleteAtCaret('fwd')) handled = false;
        break;
      case 'Tab':
        if (insertAtCaret('\t')) break;
        handled = false;
        break;
      default:
        // Printable single-char keystrokes: insert at caret.
        if (!ctrl && !e.altKey && e.key.length === 1) {
          if (insertAtCaret(e.key)) break;
        }
        handled = false;
    }
    if (handled) e.preventDefault();
  }

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (state.totalHits === 0) {
        runSearch();
      } else {
        navigateHit(e.shiftKey ? 'prev' : 'next');
      }
    } else if (e.key === 'Escape') {
      closeSearch();
    }
  });
  let searchDebounce;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(runSearch, 250);
  });
  document.getElementById('nextHit').addEventListener('click', () => navigateHit('next'));
  document.getElementById('prevHit').addEventListener('click', () => navigateHit('prev'));
  document.getElementById('closeSearch').addEventListener('click', closeSearch);
  [csCheck, wwCheck, reCheck].forEach(el => el.addEventListener('change', runSearch));
  replaceAllBtn.addEventListener('click', runReplaceAll);
  replaceInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); runReplaceAll(); }
    else if (e.key === 'Escape') { closeSearch(); }
  });

  // Go-to-line bar wiring.
  gotoInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); applyGoto(); }
    else if (e.key === 'Escape') { closeGoto(); }
  });
  gotoInput.addEventListener('input', () => {
    const raw = gotoInput.value.trim();
    if (!raw) { gotoHint.textContent = ''; return; }
    const m = /^(\d+)(?::(\d+))?$/.exec(raw);
    if (!m) { gotoHint.textContent = 'invalid'; return; }
    const n = parseInt(m[1], 10);
    if (n < 1 || n > state.totalLines) {
      gotoHint.textContent = `out of range`;
    } else {
      gotoHint.textContent = m[2] ? `→ line ${n}, col ${m[2]}` : `→ line ${n}`;
    }
  });
  document.getElementById('closeGoto').addEventListener('click', closeGoto);

  const TOO_MANY_HITS = 'Too many results: only the first ones are listed.';

  // ---- Messages from extension ------------------------------------------
  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || typeof msg.type !== 'string') return;
    switch (msg.type) {
      case 'indexing':
        showProgress();
        if (msg.state === 'start') {
          setProgress(0, 'Indexing… 0.0%');
          setStatus('Indexing…');
        } else if (msg.state === 'progress') {
          const ratio = msg.totalBytes ? (msg.bytesRead / msg.totalBytes) : 0;
          const pct = ratio * 100;
          setProgress(pct, `Indexing… ${pct.toFixed(1)}%`);
        }
        break;
      case 'ready':
        state.totalLines = msg.totalLines;
        state.language = msg.language;
        state.hljsLang = undefined; // reset cached resolver
        state.rev = Number.isInteger(msg.rev) ? msg.rev : 0;
        state.editsSent = Number.isInteger(msg.seen) ? msg.seen : 0;
        state.rangeReplyWanted = 0;
        dropLines();
        measureLineHeight();
        measureCharWidth();
        updateGutterWidth();
        recomputeVirtualGeometry();
        setProgress(100, 'Done');
        setTimeout(hideProgress, 600);
        setStatus(`${msg.fileName} — ${(msg.totalBytes / 1024 / 1024).toFixed(1)} MB`);
        state.indexReady = true;
        // Place the caret at the very start so Backspace/Delete and the
        // first printable keystroke work without requiring a prior click
        // (matches every standard text editor on freshly opened files).
        if (!state.caret && state.totalLines > 0) {
          state.caret = { line: 0, col: 0 };
        }
        render();
        // Release operations queued during indexing.
        if (state.pendingSearch) {
          state.pendingSearch = false;
          runSearch();
        }
        if (state.pendingReplace) {
          const p = state.pendingReplace;
          state.pendingReplace = null;
          askReplace(p);
        }
        break;
      case 'lines': {
        const { start, lines, requestId } = msg;
        const req = state.pending.get(requestId);
        if (!req || !Array.isArray(lines)) break; // not an answer to one of our requests
        state.pending.delete(requestId);
        // Asked before the lines were renumbered: obsolete, and whatever is
        // visible has been asked again since.
        if (req.epoch !== state.viewEpoch) break;
        // The whole requested range is answered, even when fewer lines
        // came back (end of file): nothing may stay "in flight" forever.
        for (let i = req.start; i < req.end; i++) state.inFlight.delete(i);
        // An accepted answer carries the authoritative line count.
        if (Number.isInteger(msg.totalLines) && msg.totalLines >= 0 && msg.totalLines !== state.totalLines) {
          takeTotalLines(msg.totalLines);
          clampCaretToFile();
        }
        for (let i = 0; i < lines.length; i++) {
          const idx = start + i;
          const guard = state.lineGuard.get(idx);
          if (guard !== undefined && requestId < guard) continue; // edited here since it was asked
          state.cache.set(idx, lines[i]);
        }
        // Render only if we're still in the visible zone
        if (req.start < state.visibleEnd && req.end > state.visibleStart) scheduleRender();
        break;
      }
      case 'dirty': setDirty(msg.dirty); break;
      case 'invalidate':
        // One line changed on the extension side (undo / redo of an edit).
        adoptRev(msg);
        if (sawAllEdits(msg)) {
          state.cache.delete(msg.line);
          state.inFlight.delete(msg.line);
          touchLine(msg.line);
        } else {
          // Edits of ours crossed it on the wire: they will not be applied
          // (they carry the previous revision), yet they are displayed.
          dropLines();
        }
        scheduleRender();
        break;
      case 'editRangeApplied': {
        // Authoritative message from the extension about the line
        // structure. Either the answer to one of our `editRange` (it
        // carries its requestId): applied (the view is already right if we
        // showed the edit at once, else it is reloaded now) or turned down
        // (`undone`). Or a change that did not start here: an undo, a
        // revert (`undone`), a redo (`resync`). In those cases the view is
        // reloaded.
        adoptRev(msg);
        const awaited = state.rangeReplyWanted !== 0 && msg.requestId === state.rangeReplyWanted;
        if (awaited) state.rangeReplyWanted = 0;
        // While a later edit of ours is still on its way, our own line
        // count and caret are ahead of this message.
        const settled = sawAllEdits(msg);
        if (settled) takeTotalLines(msg.totalLines);
        if (awaited || msg.undone || msg.resync) {
          dropLines();
          state.hitsByLine.clear();
          state.cachedFrom = -1;
          state.cachedTo = -1;
          if (settled) {
            clampCaretToFile();
            if (Number.isInteger(msg.caretLine) && Number.isInteger(msg.caretCol) && state.totalLines > 0) {
              setCaret({ line: msg.caretLine, col: msg.caretCol }, false, false, true);
            }
          }
          render();
        }
        break;
      }
      case 'saved': {
        setDirty(false);
        saveIndicator.classList.add('hidden');
        saveBtn.disabled = false;
        const settled = sawAllEdits(msg);
        if (settled) takeTotalLines(msg.totalLines);
        if (Number.isInteger(msg.rev) && msg.rev === state.rev) {
          // Same revision: the document reads exactly as before.
          refreshAfterSave();
        } else {
          // The file was read again from disk (it had grown): reload.
          adoptRev(msg);
          dropLines();
          if (settled) clampCaretToFile();
        }
        render();
        setStatus(`Saved — ${(msg.totalBytes / 1024 / 1024).toFixed(1)} MB`);
        break;
      }
      case 'searchCount':
        // Emitted during the search to display the progressive counter.
        if (msg.requestId !== state.searchReqId) break;
        searchCount.textContent = `${msg.count.toLocaleString()}+ found…`;
        break;
      case 'hitsRange': {
        // Response to queryHitsRange: replace the cache entirely.
        if (msg.requestId !== state.rangeReqId) break;
        state.hitsByLine.clear();
        state.cachedFrom = msg.lineFrom;
        state.cachedTo = msg.lineTo;
        for (const h of msg.hits) {
          let arr = state.hitsByLine.get(h.line);
          if (!arr) { arr = []; state.hitsByLine.set(h.line, arr); }
          arr.push({ column: h.column, length: h.length, index: h.index });
        }
        scheduleRender();
        break;
      }
      case 'hitNav': {
        if (msg.requestId !== state.navReqId) break;
        if (!msg.hit) {
          state.currentHit = null;
          state.currentHitIndex = -1;
          searchCount.textContent = 'No results';
          break;
        }
        state.currentHit = msg.hit;
        state.currentHitIndex = msg.hit.index;
        searchCount.textContent =
          `${(msg.hit.index + 1).toLocaleString()} / ${msg.total.toLocaleString()}${state.hitsTruncated ? '+' : ''}`;
        searchCount.title = state.hitsTruncated ? TOO_MANY_HITS : '';
        jumpToLine(msg.hit.line);
        // Make sure the target window's hits are loaded so the current
        // selection is visualized.
        requestVisibleHits(true);
        break;
      }
      case 'searchProgress':
        if (msg.requestId !== state.searchReqId) break;
        {
          const pct = msg.totalBytes ? ((msg.bytesRead / msg.totalBytes) * 100) : 0;
          setSearchProgress(pct);
        }
        break;
      case 'saveStart':
        saveIndicator.classList.remove('hidden');
        saveLabel.textContent = 'Saving…';
        saveBtn.disabled = true;
        setStatus('Saving…');
        break;
      case 'saveProgress': {
        const pct = msg.totalBytes ? ((msg.bytesProcessed / msg.totalBytes) * 100) : 0;
        saveLabel.textContent = `Saving… ${pct.toFixed(1)}%`;
        break;
      }
      case 'saveStage':
        if (msg.stage === 'reindex') saveLabel.textContent = 'Reindexing…';
        break;
      case 'saveError':
        saveIndicator.classList.add('hidden');
        saveBtn.disabled = false;
        setStatus('Save error: ' + msg.message);
        break;
      case 'searchDone':
        if (msg.requestId !== state.searchReqId) break;
        state.searchActive = false;
        state.totalHits = msg.totalHits || 0;
        state.hitsTruncated = !!msg.truncated;
        if (state.totalHits === 0) {
          searchCount.textContent = 'No results';
          state.currentHit = null;
          state.currentHitIndex = -1;
        } else {
          // Show “0 / N” immediately then jump to the first hit.
          searchCount.textContent = `${state.totalHits.toLocaleString()}${state.hitsTruncated ? '+' : ''} found`;
          searchCount.title = state.hitsTruncated ? TOO_MANY_HITS : '';
          // Select the first hit (equivalent to the old gotoHit(0) fired
          // when the first hits arrived, but now the extension answers in
          // the next message).
          navigateHit('first');
          // In parallel, load the visible hits right now to show
          // highlights where the user is looking.
          requestVisibleHits(true);
        }
        setSearchProgress(null);
        scheduleRender();
        break;
      case 'replaceProgress': {
        // The file is being rewritten: editing waits until it is done
        // (banner + lock), search and scrolling stay available.
        if (!state.replaceLocked) setReplaceLock(true);
        replaceAllBtn.disabled = true;
        const pct = msg.totalBytes ? ((msg.bytesProcessed / msg.totalBytes) * 100) : 0;
        setReplaceProgress(pct, msg.replacements);
        replaceProgress.textContent = '';
        break;
      }
      case 'replaceDone': {
        replaceAllBtn.disabled = false;
        setReplaceLock(false);
        setReplaceProgress(null);
        replaceProgress.textContent = `${msg.replacements.toLocaleString()} replacement(s)`;
        // The file was rewritten extension-side: clear the cache and
        // re-run the search with the new contents.
        adoptRev(msg);
        if (sawAllEdits(msg)) takeTotalLines(msg.totalLines);
        dropLines();
        if (sawAllEdits(msg)) clampCaretToFile();
        resetSearchState();
        setDirty(false);
        setStatus(`Saved after replacement — ${(msg.totalBytes / 1024 / 1024).toFixed(1)} MB`);
        render();
        if (searchInput.value) runSearch();
        break;
      }
      case 'replaceError': {
        replaceAllBtn.disabled = false;
        setReplaceLock(false);
        setReplaceProgress(null);
        replaceProgress.textContent = '';
        setStatus('Replace error: ' + msg.message);
        break;
      }
      case 'replaceCancelled':
        // The user cancelled the modal confirmation extension-side.
        replaceAllBtn.disabled = false;
        setReplaceLock(false);
        replaceProgress.textContent = '';
        setReplaceProgress(null);
        break;
      case 'error':
        setStatus('Error: ' + msg.message);
        break;
    }
  });
})();
