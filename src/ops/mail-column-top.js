// A column of the email starts level with the ones beside it, whatever it opens on. A picture has no space of its own
// above it and words have, so the first words of a column give theirs up, and the column carries the space instead
// (mail-columns.js): the same above each, side by side on a desktop and one below the other on a phone.
// The regular expression's `exec` is taken at load, as in the rest of the renderer.
const apply = Reflect.apply, exec = RegExp.prototype.exec, slice = String.prototype.slice;
const FLAT = 'margin-top: 0;';
const OPENING = /^<(?:h[1-6]|p|[uo]l(?: start="-?\d{1,16}")?)( style="[^"]*)?/;

/** A row's markup, its first heading, paragraph or list without the space above it. @param {string} html */
export function flatTop(html) {
  const found = apply(exec, OPENING, [html]);
  if (found === null) return html;
  const at = found[0].length;
  return apply(slice, html, [0, at]) + (found[1] === undefined ? ` style="${FLAT}"` : ` ${FLAT}`)
    + apply(slice, html, [at]);
}

/** The pattern of a style attribute, or several joined by `|`, that may also have given up that space.
 * @param {string} styles */
export const orFlat = (styles) => styles.replace(/;"(?=\||$| role)/g, `;(?: ${FLAT})?"`);
export const FLAT_STYLE = ` style="${FLAT}"`;
