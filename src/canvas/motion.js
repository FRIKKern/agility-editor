// How long things take on the canvas, in one place, so that the feel can be shared. In ms, unless it says another.
export const MOTION = {
  /** What was let go flies to its place. */ land: 250,
  /** The others slide, to make room for it. */ makeRoom: 200,
  /** The sheet under the words goes, once they have landed. */ sheetGoes: 120,
  ease: 'ease',
  /** In an article a block goes sideways only when it is carried this far, in px. */ sideways: 80,
  /** A block held this near the window's lower or upper edge scrolls the page, in px, and how fast: px a second where
   * the edge's own part begins, and right at the edge. */
  edgeBelow: 60, edgeAbove: 40, scrollFrom: 143, scrollTo: 700,
};

/** A block that is carried, and those it is carried past. Fluid Editor's own numbers, from its app/src. What lands and
 * what slides take the same time and the same curve, so none of them can meet on the way. In ms. */
export const DRAG = {
  /** video-mini-drag.js:72 */ land: 200, makeRoom: 200, ease: 'ease-out',
  /** Not from there. The paper goes when all have come to rest. */ sheetGoes: 100,
  /** The open place comes when the others have gone from it, as Fluid's grid does (editor-frame.css:16). */
  opens: 100, openEase: 'ease-in',
};

/** Whether the author has asked for less motion: then nothing slides. @param {Document} doc */
export const isCalm = (doc) => Boolean(doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
