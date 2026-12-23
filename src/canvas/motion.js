// How long things take on the canvas, in one place, so that the feel can be shared. In ms, but for the easing.
export const MOTION = {
  /** What was let go flies to its place. */ land: 250,
  /** The others slide, to make room for it. */ makeRoom: 200,
  ease: 'ease',
};

/** Whether the author has asked for less motion: then nothing slides. @param {Document} doc */
export const isCalm = (doc) => Boolean(doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
