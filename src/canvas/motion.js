// How long things take on the canvas, in one place, so that the feel can be shared. In ms, unless it says another.
export const MOTION = {
  /** What was let go flies to its place, and the others slide to make room for it: as one. */ makeRoom: 200,
  /** A picture goes from the size it had in the hand to the one it got. */ settle: 250,
  ease: 'ease',
  /** In an article a block goes sideways only when it is carried this far, in px. */ sideways: 80,
  /** A block held this near the lower or upper visible edge scrolls the page, in px, and how fast: px a second where
   * the edge's own part begins, and right at the edge. */
  edgeBelow: 60, edgeAbove: 40, scrollFrom: 143, scrollTo: 700,
};

/** Whether the author has asked for less motion: then nothing slides. @param {Document} doc */
export const isCalm = (doc) => Boolean(doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
