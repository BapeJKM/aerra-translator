// Where the selection dot and the translation panel go, in viewport pixels (position: fixed).

const MARGIN = 8;
export const DOT_SIZE = 22;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));

/** Just after the end of the selection, inside the viewport. */
export function dotPosition(rect, viewport) {
  return {
    left: clamp(rect.right + 4, MARGIN, viewport.width - DOT_SIZE - MARGIN),
    top: clamp(rect.bottom + 4, MARGIN, viewport.height - DOT_SIZE - MARGIN),
  };
}

/** Below the selection, or above it when there is no room below; never past an edge. */
export function panelPosition(rect, size, viewport) {
  const below = rect.bottom + MARGIN;
  const top = below + size.height <= viewport.height - MARGIN ? below : Math.max(MARGIN, rect.top - MARGIN - size.height);
  const left = clamp(rect.left, MARGIN, Math.max(MARGIN, viewport.width - size.width - MARGIN));
  return { left, top };
}
