// One line for the start of an article's title, headings, text, lists and quotes, in the editor and for readers. The
// title and a link also end with the column, and so does a block with words from right to left, which start there.
// Everything else keeps its width. startOnLine is the editor's half of the start, inline since layout.css is at its
// byte budget; layout.css has the end. lineCss is the whole rule for the live page and a site page.

/**
 * Bullets and numbers hang outside the line, so the words line up. A marker takes the margins of the block, the canvas
 * and the page. Where enlarged text needs more room than that, the words move in instead.
 */
const HANGING = [
  ['margin-inline-start', 'max(-1.5em, var(--agility-unit) * -5 - var(--agility-vw, 1vw) * 2)'],
  ['padding-inline-start', '1.5em'],
];
/** On a phone the block is widened to hold the markers, or the edge of a selected block would cut them off. */
const LIST_ROOM = [
  ['margin-inline-start', 'min(0px, var(--inset) - 2 * var(--pad))'],
  ['padding-inline-start', 'max(var(--inset), 2 * var(--pad))'],
];

/** @param {HTMLElement} node @param {string[][]} rules */
function set(node, rules) {
  for (let i = 0; i < rules.length; i++) node.style.setProperty(rules[i][0], rules[i][1]);
}

/** @param {HTMLElement} node an article's block on the canvas @param {HTMLElement} content */
export function startOnLine(node, content) {
  const tag = content.localName, list = tag === 'ul' || tag === 'ol';
  // Headings, text, buttons and links carry a direction. Pictures, cards and forms leave it to their parts.
  if (!list && tag !== 'blockquote' && !content.hasAttribute('dir')) return;
  node.dataset.line = '';
  set(node, list ? LIST_ROOM : [['padding-inline-start', 'var(--inset)']]);
  if (list) set(content, HANGING);
}

/** @param {string[][]} rules @param {string} [end] */
const text = (rules, end = '') => rules.map(([key, value]) => `${key}: ${value}${end};`).join(' ');

/** @param {string} scope */
export function lineCss(scope) {
  const block = `${scope} [data-article] [data-slot=agility-block]`;
  // A list of steps carries its own margin inline.
  return `${block} > :is(p,[dir]):not([data-slot]) { max-inline-size: var(--agility-column); }
${block}:has(> :is([dir],blockquote)) { padding-inline-start: var(--inset); }
${block}:has(> :is(a,h1)),
${block}:has(> :is([dir],ul,ol,blockquote)):has(:dir(rtl)) { padding-inline-end: var(--inset); }
${block}:has(> :is(ul,ol)) { ${text(LIST_ROOM)} }
${block} > :is(ul,ol) { ${text(HANGING, ' !important')} }`;
}
