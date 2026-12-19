// How Web draws a form block, on the canvas (DOM) and on the live page (markup) from the same parts, as prose.js does
// for words: its title (strong) and intro, each question's label above a box with its value, placeholder or a dash
// (muted), then its submit action drawn like an action button. Nothing here takes input: the canvas arranges the
// page and never edits through a form. Structure is inline, so layout.css keeps its budget; colour is BarkUI tokens.
// Nothing collects a form's answers yet, so a line under its Submit says so, and why, on the canvas as on the live
// page: Check page compares their words. On the live page Submit is a button a reader can reach, marked unavailable
// and described by that line.
// The block is read by formWords (model/form-words.js). The markup options are read as own data, each field once
// per call: no getter, prototype member or trap supplies a mark, escaper or note, and a hostile or revoked proxy is
// no options. Parts have no prototype and lists are built as data with built-ins taken at load, so no planted
// Object.prototype or Array.prototype member adds an attribute, slot or child, and no replaced built-in runs. Words a
// throwing escaper refuses, or answers with no string, are left out.
import { measuredStyle } from './reader-type.js';
import { formWords } from '../model/form-words.js';

/** The line under a live form's Submit. */
export const FORM_PREVIEW = 'This form is a preview and can’t be sent yet: nothing collects its answers.';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ tag: string, slot?: string, style?: string, text?: string, attrs?: string, children?: Part[] }} Part */

// Taken once, so a page that replaces one cannot change what a form draws.
const apply = Reflect.apply, construct = Reflect.construct, define = Object.defineProperty;
const describe = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn, SavedArray = Array;

const UNIT = 'var(--agility-unit, var(--ui-spacing, 0.25rem))';
const PAD = `padding: ${UNIT} calc(${UNIT}*2);`;
const GAP = `display: grid; gap: calc(${UNIT}*2); margin: 0;`;
const STYLE_ROOT = `${GAP} overflow-wrap: anywhere;`;
const STYLE_LINE = 'margin: 0;';
const STYLE_BOX = `margin: 0; border: 1px dashed var(--ui-border); ${PAD} color: var(--ui-muted-foreground);`;
const STYLE_SUBMIT = `display: inline-block; ${PAD} background: var(--ui-primary); `
  + 'color: var(--ui-primary-foreground);';
const STYLE_BUTTON = 'border: 0; font: inherit; cursor: not-allowed;';
const STYLE_NOTE = 'margin: 0; color: var(--ui-muted-foreground);';

/** A list of `length` holes, each filled by `put`: no Array.prototype member or setter runs.
 * @param {number} length @returns {Part[]} */
const dense = (length) => /** @type {Part[]} */ (construct(SavedArray, [length]));

/** Defines `value` at `index` as data, so no prototype setter runs. @param {unknown[]} list @param {number} index
 * @param {unknown} value */
function put(list, index, value) {
  const entry = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
  define(list, index, /** @type {PropertyDescriptor} */ (entry));
}

/** A part with no prototype: a key it lacks is undefined, whatever Object.prototype holds.
 * @param {string} tag @param {string | undefined} slot @param {string | undefined} style
 * @param {string | undefined} text @param {string | undefined} attrs @param {Part[] | undefined} children
 * @returns {Part} */
function part(tag, slot, style, text, attrs, children) {
  const run = tag === 'p' && children?.[0]?.tag === 'strong' ? children[0].text : text;
  if (run && tag !== 'strong') {
    const padded = tag === 'dd' || slot === 'agility-form-submit';
    const kind = tag === 'p' && children ? 'strong' : padded ? 'padded' : 'plain';
    style = measuredStyle(run, style, kind);
  }
  const out = { __proto__: null, tag, slot, style, text, attrs, children };
  return /** @type {Part} */ (/** @type {unknown} */ (out));
}

/** What a form draws, or null for any other block. With `note` (a string), the id of the line under Submit, its
 * Submit is the live page's unavailable button. @param {Block} block @param {string} [note] @returns {Part | null} */
export function formParts(block, note) {
  const form = formWords(block);
  if (!form) return null;
  const said = typeof note === 'string' && note !== '' ? note : '';
  const fields = form.fields, count = fields.length;
  const children = dense((form.title ? 1 : 0) + (form.intro ? 1 : 0) + (count ? 1 : 0) + 2);
  let at = 0;
  if (form.title) {
    const strong = dense(1);
    put(strong, 0, part('strong', undefined, undefined, form.title, undefined, undefined));
    put(children, at++, part('p', undefined, STYLE_LINE, undefined, undefined, strong));
  }
  if (form.intro) put(children, at++, part('p', undefined, STYLE_LINE, form.intro, undefined, undefined));
  if (count) {
    const rows = dense(count);
    for (let i = 0; i < count; i += 1) {
      const row = dense(2);
      put(row, 0, part('dt', undefined, undefined, fields[i].label, undefined, undefined));
      put(row, 1, part('dd', undefined, STYLE_BOX, fields[i].value, undefined, undefined));
      put(rows, i, part('div', undefined, undefined, undefined, undefined, row));
    }
    put(children, at++, part('dl', undefined, GAP, undefined, undefined, rows));
  }
  const submit = dense(1);
  put(submit, 0, said ? part('button', 'agility-form-submit', `${STYLE_SUBMIT} ${STYLE_BUTTON}`, form.submit,
    ` type="button" aria-disabled="true" aria-describedby="${said}"`, undefined)
    : part('span', 'agility-form-submit', STYLE_SUBMIT, form.submit, undefined, undefined));
  put(children, at++, part('p', undefined, STYLE_LINE, undefined, undefined, submit));
  put(children, at, part('p', undefined, STYLE_NOTE, FORM_PREVIEW, said ? ` id="${said}"` : undefined, undefined));
  return part('div', 'agility-form', STYLE_ROOT, undefined, undefined, children);
}

/** @param {Document} doc @param {Part} each @returns {HTMLElement} */
function build(doc, each) {
  const node = doc.createElement(each.tag);
  if (each.slot) node.dataset.slot = each.slot;
  if (each.style) node.setAttribute('style', each.style);
  if (each.text !== undefined) node.textContent = each.text;
  const children = each.children;
  for (let i = 0; children && i < children.length; i += 1) node.append(build(doc, children[i]));
  return node;
}

/** The canvas's form, or null for any other block. @param {Document} doc @param {Block} block */
export function buildForm(doc, block) {
  const parts = formParts(block);
  return parts && build(doc, parts);
}

/** The own enumerable data at `key` of the options, read once; undefined for anything else.
 * @param {object} opts @param {string} key */
function option(opts, key) {
  const field = describe(opts, key);
  return field && hasOwn(field, 'value') && field.enumerable === true ? field.value : undefined;
}

/** @param {Part} each @param {string} extra @param {(text: string) => string} say @returns {string} */
function html(each, extra, say) {
  const { tag, slot, style, text, attrs } = each, children = each.children;
  let inner = text === undefined ? '' : say(text);
  for (let i = 0; children && i < children.length; i += 1) inner += html(children[i], '', say);
  return `<${tag}${extra}${attrs ?? ''}${slot ? ` data-slot="${slot}"` : ''}${style ? ` style="${say(style)}"` : ''}>`
    + `${inner}</${tag}>`;
}

/**
 * The live page's form as markup: the same parts, `mark` (the block's data attribute) on the outer element. `note`
 * is an escaped id for the line under a Submit that can't send, as on /live. Options that are not own data draw
 * nothing; a mark or note that is no string is none.
 * @param {Block} block @param {{ mark: string, escape: (text: unknown) => string, note?: string }} opts
 */
export function formHtml(block, opts) {
  let mark, escape, note;
  try {
    if (opts === null || typeof opts !== 'object') return '';
    mark = option(opts, 'mark');
    escape = option(opts, 'escape');
    note = option(opts, 'note');
  } catch {
    return '';
  }
  if (typeof escape !== 'function') return '';
  /** @param {string} text */
  const say = (text) => {
    try {
      const out = apply(escape, undefined, [text]);
      return typeof out === 'string' ? out : '';
    } catch {
      return '';
    }
  };
  const parts = formParts(block, typeof note === 'string' ? note : undefined);
  return parts ? html(parts, ` ${typeof mark === 'string' ? mark : ''}`, say) : '';
}
