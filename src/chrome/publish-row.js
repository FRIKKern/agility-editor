// One change in the publish panel: what it is, and what readers see now beside what they will see.

/** @typedef {import('./publish-changes.js').Change} Change */

/** From this many characters a text has a box of its own height. */
const LONG = 400;
const KINDS = { added: 'New', removed: 'Removed', changed: 'Changed', moved: 'Moved', unseen: '' };

/** @param {Document} doc @param {string} tag @param {string} [text] @param {string} [style] */
export function make(doc, tag, text = '', style = '') {
  const node = doc.createElement(tag);
  if (text) node.textContent = text;
  if (style) node.setAttribute('style', style);
  return node;
}

/** One change: what it is, a sentence when the words don't say it, then its words now and after, whole. Side by side
 * where there is room. @param {Document} doc @param {Change} change */
export function changeRow(doc, { kind, what, from, to, note }) {
  const item = make(doc, 'li', '', 'display:grid;gap:.5rem;padding-block:1rem;min-width:0;overflow-wrap:anywhere;'
    + 'border-block-start:1px solid var(--ui-input)');
  const name = make(doc, 'p', '', 'margin:0');
  name.append(make(doc, 'strong', KINDS[kind]), ` · ${what}`);
  item.append(name);
  if (note) item.append(make(doc, 'p', note, 'margin:0;max-width:70ch'));
  if (from === to) return item;
  const sides = make(doc, 'dl', '', 'margin:0;display:grid;gap:.5rem;'
    + 'grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr))');
  // The new words have the strong line, so the eye finds what will be public.
  for (const [label, words, line, had] of /** @type {const} */ ([
    ['Readers see now', from, '1px solid var(--ui-input)', kind !== 'added'],
    ['After you publish', to, '3px solid var(--ui-foreground)', kind !== 'removed'],
  ])) {
    if (!had) continue;
    const side = make(doc, 'div', '', `min-width:0;padding:.125rem .75rem;border-inline-start:${line}`);
    const long = words.length > LONG;
    const text = make(doc, words ? 'div' : 'em', words || 'no words', 'white-space:pre-wrap');
    // A long text is scrolled in its own box, by keyboard too.
    if (long) {
      text.setAttribute('style', 'white-space:pre-wrap;max-block-size:16rem;overflow:auto');
      text.tabIndex = 0;
      text.setAttribute('role', 'group');
      text.setAttribute('aria-label', `${label}: ${what}`);
    }
    const body = make(doc, 'dd', '', 'margin:0');
    body.append(text);
    side.append(make(doc, 'dt', label, 'font-size:.8125rem;font-weight:600;margin-block-end:.25rem'), body);
    sides.append(side);
  }
  item.append(sides);
  return item;
}
