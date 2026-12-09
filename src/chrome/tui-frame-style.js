/** Past either edge a column hides behind, a shade shows (macOS hides the scrollbar): each end's cover scrolls with the
 * text and hides its shade once that end is reached. */
const SHADE = 'background: ' +
  'linear-gradient(to right, var(--ui-background) 50%, transparent) left / 1.5rem 100% no-repeat local, ' +
  'linear-gradient(to left, var(--ui-background) 50%, transparent) right / 1.5rem 100% no-repeat local, ' +
  'radial-gradient(farthest-side at 0 50%, var(--ui-muted-foreground), transparent) left / 0.5rem 100% no-repeat, ' +
  'radial-gradient(farthest-side at 100% 50%, var(--ui-muted-foreground), transparent) right / 0.5rem 100% no-repeat;';

/** The container's width less a 16px scrollbar, expressed as a ratio to the default text size. */
const WIDTH = 'atan2(100cqi - 16px, 16px)';

/**
 * The Terminal preview frame's inline style. It scrolls past 24 lines, and its font shrinks (to 0.625rem at least)
 * until `cols` cells fit the nearest container. Allow 0.62em per cell and round the fit down to a whole pixel at the
 * default 16px size to leave room for renderers that round glyph advances. Scale that fit, the floor and the ceiling by
 * the reader's root font size, so larger text can scroll inside the frame.
 * @param {number} cols
 */
export const frameStyle = (cols) => {
  const fit = `sin(${WIDTH}) / cos(${WIDTH}) / ${cols} / 0.62`;
  return `max-block-size: 24lh; overflow: auto; ${SHADE} ` +
    `font-size: clamp(0.625rem, ${fit} * 1rem, 1rem); ` +
    `font-size: clamp(0.625rem, round(down, ${fit}, 0.0625) * 1rem, 1rem);`;
};
