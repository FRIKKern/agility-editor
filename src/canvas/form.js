// How Web draws a form block, on the canvas (DOM) and on the live page (markup) from the same parts, as prose.js does
// for words: its title (strong) and intro, each question's label above a box with its value, placeholder or a dash
// (muted), then its submit action drawn like an action button. Nothing here takes input: the canvas arranges the
// page and never edits through a form. Structure is inline, so layout.css keeps its budget; colour is BarkUI tokens.
import { formWords } from '../model/form-words.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ tag: string, slot?: string, style?: string, text?: string, children?: Part[] }} Part */

const UNIT = 'var(--agility-unit, var(--ui-spacing, 0.25rem))';
const PAD = `padding: ${UNIT} calc(${UNIT}*2);`;
const GAP = `display: grid; gap: calc(${UNIT}*2); margin: 0;`;
const STYLE = {
  root: `${GAP} overflow-wrap: anywhere;`,
  line: 'margin: 0;',
  box: `margin: 0; border: 1px dashed var(--ui-border); ${PAD} color: var(--ui-muted-foreground);`,
  submit: `display: inline-block; ${PAD} background: var(--ui-primary); color: var(--ui-primary-foreground);`,
};

/** What a form draws, or null for any other block. @param {Block} block @returns {Part | null} */
export function formParts(block) {
  const form = formWords(block);
  if (!form) return null;
  /** @type {Part[]} */ const children = [];
  if (form.title) children.push({ tag: 'p', style: STYLE.line, children: [{ tag: 'strong', text: form.title }] });
  if (form.intro) children.push({ tag: 'p', style: STYLE.line, text: form.intro });
  if (form.fields.length) {
    children.push({ tag: 'dl', style: GAP, children: form.fields.map(({ label, value }) => ({
      tag: 'div', children: [{ tag: 'dt', text: label }, { tag: 'dd', style: STYLE.box, text: value }],
    })) });
  }
  children.push({ tag: 'p', style: STYLE.line, children: [
    { tag: 'span', slot: 'agility-form-submit', style: STYLE.submit, text: form.submit },
  ] });
  return { tag: 'div', slot: 'agility-form', style: STYLE.root, children };
}

/** @param {Document} doc @param {Part} part @returns {HTMLElement} */
function build(doc, { tag, slot, style, text, children = [] }) {
  const node = doc.createElement(tag);
  if (slot) node.dataset.slot = slot;
  if (style) node.setAttribute('style', style);
  if (text !== undefined) node.textContent = text;
  for (const child of children) node.append(build(doc, child));
  return node;
}

/** The canvas's form, or null for any other block. @param {Document} doc @param {Block} block */
export function buildForm(doc, block) {
  const parts = formParts(block);
  return parts && build(doc, parts);
}

/**
 * The live page's form as markup: the same parts, `mark` (the block's data attribute) on the outer element.
 * @param {Block} block @param {{ mark: string, escape: (text: unknown) => string }} opts
 */
export function formHtml(block, { mark, escape }) {
  /** @param {Part} part @param {string} [extra] @returns {string} */
  const html = ({ tag, slot, style, text, children = [] }, extra = '') => {
    const attrs = `${extra}${slot ? ` data-slot="${slot}"` : ''}${style ? ` style="${escape(style)}"` : ''}`;
    return `<${tag}${attrs}>${text === undefined ? '' : escape(text)}${children.map((c) => html(c)).join('')}</${tag}>`;
  };
  const parts = formParts(block);
  return parts ? html(parts, ` ${mark}`) : '';
}
