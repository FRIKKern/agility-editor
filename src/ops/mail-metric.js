// How Email draws a metric (a callout whose tone is 'metric', block-words.js): its figure, the callout's title, large
// over its label. The figure keeps its size in pixels even in clients that ignore custom properties.
// Built-ins are taken at load and called through apply, so a page that replaces one later cannot change which
// callout fits; a matched note is read as own data, so no getter, prototype index or proxy trap supplies its words.
import { darkFill, darkInk, darkMuted, lightFill, lightInk } from './mail-card-tokens.js';
import { decode } from './mail-entities.js';
import { AUTO_DIR } from './mail-preheader.js';

const apply = Reflect.apply, { getOwnPropertyDescriptor: describe, hasOwn } = Object, isArray = Array.isArray;
const exec = RegExp.prototype.exec, { replaceAll, startsWith } = String.prototype;

// Visible words, as block-words.js `hasText` reads them; a pattern of this module's own, run through exec.
const VISIBLE = /[^\s\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}\p{Mark}⠀]/u;

export const FIGURE = ' style="font-size: 28px; line-height: 1.2;"';
// How a callout's title opens, a figure or not, as mail-markup.js reads it back (a pattern source).
export const TITLE = `<p(?:${apply(replaceAll, FIGURE, ['.', '\\.'])})?${AUTO_DIR}><strong>`;
// Every mail client gets an opaque pair even when it ignores custom properties or light-dark().
// The panel, the source view and the standalone export all carry this same checked cell.
const neutral = (channel) => '#' + channel.toString(16).padStart(2, '0').repeat(3);
const fill = neutral(lightFill), ink = neutral(lightInk);
export const NIGHT_FILL = neutral(darkFill), NIGHT_INK = neutral(darkInk), NIGHT_MUTED = neutral(darkMuted);
export const CARD_FILL = `background-color: ${fill}; color: ${ink}; `
  + `background-color: light-dark(${fill}, ${NIGHT_FILL}); color: light-dark(${ink}, ${NIGHT_INK});`;
export const METRIC_CELL = ` data-block-type="callout" style="padding: 12px 16px; ${CARD_FILL}"`;

// Read in place of a slot that is an accessor, or of a list whose trap throws: it fits no callout.
const REFUSED = { __proto__: null };

/** The own data at `at` of a list, undefined when it has none there, REFUSED for an accessor or a trap that throws.
 * @param {object} list @param {number} at @returns {unknown} */
function ownAt(list, at) {
  try {
    const slot = apply(describe, undefined, [list, at]);
    if (slot === undefined) return undefined;
    return apply(hasOwn, undefined, [slot, 'value']) ? slot.value : REFUSED;
  } catch {
    return REFUSED;
  }
}

/** Whether a list, a proxy whose trap throws being none. @param {unknown} value */
function isList(value) {
  try {
    return apply(isArray, undefined, [value]);
  } catch {
    return false;
  }
}

/**
 * Whether a callout read back from Email is one mail-render.js writes. A title is drawn only when it has visible
 * words, on every surface (block-words.js), and it is a figure exactly when its cell is a metric's: the cell carries
 * the tone, so a plain callout never takes the figure's size and a metric never loses it. A note that is not a list
 * whose words are own strings fits nothing.
 * @param {RegExpExecArray} note the callout's words, matched from TITLE @param {string | undefined} cell the row's cell
 */
export function calloutFits(note, cell) {
  if (!isList(note)) return false;
  const title = ownAt(note, 1);
  if (title === undefined) return true;
  if (typeof title !== 'string' || apply(exec, VISIBLE, [decode(title)]) === null) return false;
  const words = ownAt(note, 0);
  return typeof words === 'string' && apply(startsWith, words, [`<p${FIGURE}`]) === (cell === METRIC_CELL);
}
