/** Past either edge a column hides behind, a shade shows (macOS hides the scrollbar): each end's cover scrolls with the
 * text and hides its shade once that end is reached. */
const SHADE = 'background: var(--task-mark, none), ' +
  'linear-gradient(to right, var(--ui-background) 50%, transparent) left / 1.5rem 100% no-repeat local, ' +
  'linear-gradient(to left, var(--ui-background) 50%, transparent) right / 1.5rem 100% no-repeat local, ' +
  'radial-gradient(farthest-side at 0 50%, var(--ui-muted-foreground), transparent) left / 0.5rem 100% no-repeat, ' +
  'radial-gradient(farthest-side at 100% 50%, var(--ui-muted-foreground), transparent) ' +
  'right / 0.5rem 100% no-repeat, var(--ui-background, Canvas);';

/** The container's width less a 16px scrollbar, expressed as a ratio to the default text size. */
const WIDTH = 'atan2(100cqi - 16px, 16px)';

/**
 * The frame scrolls past 24 lines. Keep rows close enough for box-drawing sides to touch.
 * Allow 0.63em per cell for wider advances, including a 10px glyph at 16px,
 * and reserve 16px for a classic scrollbar. Use a continuous fit so small width changes don't cost a full pixel.
 * Scale the fit, floor and ceiling by the reader's root font size so larger text can scroll inside the frame.
 * @param {number} cols
 */
export const frameStyle = (cols) => `max-block-size: 24lh; overflow: auto; ${SHADE} line-height: 1.15; ` +
  `font-size: clamp(0.625rem, sin(${WIDTH}) / cos(${WIDTH}) * 1rem / ${cols} / 0.63, 1rem);`;
