/** Past either edge a column hides behind, a shade shows (macOS hides the scrollbar): each end's cover scrolls with the
 * text and hides its shade once that end is reached. */
const SHADE = 'background: ' +
  'linear-gradient(to right, var(--ui-background) 50%, transparent) left / 1.5rem 100% no-repeat local, ' +
  'linear-gradient(to left, var(--ui-background) 50%, transparent) right / 1.5rem 100% no-repeat local, ' +
  'radial-gradient(farthest-side at 0 50%, var(--ui-muted-foreground), transparent) left / 0.5rem 100% no-repeat, ' +
  'radial-gradient(farthest-side at 100% 50%, var(--ui-muted-foreground), transparent) right / 0.5rem 100% no-repeat;';

/** The container's width less a scrollbar (1rem), against the default 16px text size; sin / cos of it is the ratio. */
const WIDTH = 'atan2(100cqi - 1rem, 16px)';

/**
 * The Terminal preview frame's inline style. It scrolls past 24 lines, and its font shrinks (to 0.625rem at least)
 * until `cols` cells fit the nearest container, so no column hides past the edge while there is room. 0.61em is a
 * monospace advance plus slack. The fit is worked out at the default 16px text size and scaled by the reader's own
 * (1rem), so a larger text setting enlarges the frame, which then scrolls.
 * @param {number} cols
 */
export const frameStyle = (cols) => `max-block-size: 24lh; overflow: auto; ${SHADE} ` +
  `font-size: clamp(0.625rem, sin(${WIDTH}) / cos(${WIDTH}) * 1rem / ${cols} / 0.61, 1rem);`;
