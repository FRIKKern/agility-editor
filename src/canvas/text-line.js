// One line for the start of an article's title, headings, text and lists, in the editor and for readers. The title and
// a link also end with the column, and so does a block with words from right to left, which start there.
// Everything else keeps its width. startOnLine is the editor's half of the start, inline since layout.css is at its
// byte budget; layout.css has the end. lineCss is the whole rule for the live page and a site page.

/** The digits in a list's longest number, for the room its marker takes. One needs no saying.
 * @param {number} first @param {number} last */
export function markerStyle(first, last) {
  const a = `${first}`.length, b = `${last}`.length, digits = a > b ? a : b;
  return digits > 1 ? `--digits: ${digits};` : '';
}

/** A marker: its digits, a full stop and a space. A bullet takes as much as one digit. */
const MARKER = '(var(--digits, 1) * 1ch + 0.55em)';
/**
 * Bullets and numbers hang outside the line where the block's own inset holds them whole, clear of a chosen block's
 * frame. Elsewhere, as on a phone or beside large text, the marker stands on the line and the words move in. The part
 * of the block beyond the text column is that inset; it either holds the marker or, times 999, gives nothing.
 */
const HANGING = [
  ['margin-inline-start', `calc(-1 * clamp(0px, (100% - var(--agility-column) - ${MARKER}) * 999, ${MARKER}))`],
  ['padding-inline-start', `calc(${MARKER})`],
];
/** The block's words start on the line. */
const START = [['padding-inline-start', 'var(--inset)']];
/** A task list has its boxes among its words. */
const NO_MARKER = [['padding-inline-start', '0px']];

/** @param {HTMLElement} node @param {string[][]} rules */
function set(node, rules) {
  for (let i = 0; i < rules.length; i++) node.style.setProperty(rules[i][0], rules[i][1]);
}

/** @param {HTMLElement} node an article's block on the canvas @param {HTMLElement} content */
export function startOnLine(node, content) {
  const tag = content.localName, list = tag === 'ul' || tag === 'ol';
  // Headings, text, buttons and links carry a direction. Pictures, cards and forms leave it to their parts.
  if (!list && !content.hasAttribute('dir')) return;
  node.dataset.line = '';
  set(node, START);
  if (list) set(content, content.getAttribute('role') === 'list' ? NO_MARKER : HANGING);
}

/** Puts a new paragraph, with no block yet, below the words of `node`. It starts where it will stand once it is one:
 * a picture is wider than the text, so below it the line is moved in to the column, which stands in the middle.
 * @param {HTMLElement} node @param {HTMLElement} content */
export function putBelow(node, content) {
  content.style.marginBlock = 'var(--agility-gap-m) 0';
  lineBelow(node, content);
  node.append(content);
}
/** @param {HTMLElement} node @param {HTMLElement} content */
export function lineBelow(node, content) {
  const wide = node.dataset.line === undefined && node.closest('[data-article]');
  set(content, [['margin-inline-start', wide ? 'max(0px, 50% - var(--agility-column) / 2)' : '']]);
}

/** @param {string[][]} rules @param {string} [end] */
const text = (rules, end = '') => rules.map(([key, value]) => `${key}: ${value}${end};`).join(' ');

/** @param {string} scope */
export function lineCss(scope) {
  const block = `${scope} [data-article] [data-slot=agility-block]`;
  // A list of steps carries its own margin inline.
  return `${block} > :is(p,[dir]):not([data-slot]) { max-inline-size: var(--agility-column); }
${block}:has(> :is([dir],ul,ol)) { ${text(START)} }
${block}:has(> :is(a,h1)),
${block}:has(> :is([dir],ul,ol)):has(:dir(rtl)) { padding-inline-end: var(--inset); }
${block} > :is(ul,ol) { ${text(HANGING, ' !important')} }
${block} > [role=list] { ${text(NO_MARKER, ' !important')} margin-inline-start: 0 !important; }`;
}
