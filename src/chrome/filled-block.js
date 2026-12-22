// What a document field can fill in a block, what of the block goes into a new field, and what the block keeps when it
// stops: its words, a button's link or a picture. The panel "Fill from a field" and its steps (field-flow.js) ask here.
import { fieldIssue, patchSet } from '../core/block-content.js';
import { canvasLabel, shortLabel } from '../model/block-name.js';
import { blockWords, headingWords, paragraphWords } from '../model/block-words.js';
import { acceptsFieldValue, projectBlock } from '../model/binding.js';
import { boundField, displayBlock, fieldTitle, figureSource } from '../model/bound-display.js';
import { compatibleTypes } from '../model/doc-fields.js';
import { fieldGone } from '../model/missing-field.js';
import { paragraphRuns, portableParagraph } from '../model/paragraph-runs.js';
import { getTypeContract } from '../model/type-contracts.js';
import { isActionHref, isImageSrc } from '../ops/patch-block.js';

/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/** @typedef {'text' | 'rich' | 'media' | 'link'} Mode */

/** @type {Partial<Record<DocField['type'], Mode>>} */
const MODES = { string: 'text', text: 'text', portableDoc: 'rich', image: 'media', url: 'link' };
// A block of these types has one slot a field can fill, so its saved binding names no mode.
const SETTLED = new Set(['heading', 'figure', 'image', 'action', 'button', 'link']);
const PARAGRAPHS = new Set(['paragraph', 'rich-text']);

/** @param {DocField['type']} type */
export const modeOf = (type) => MODES[type];

/** The block as the author sees it: with its field's content while it is filled, null while its field has none. The
 * words it had before it was filled are stored in it all the time, but on no surface: nothing may offer, copy or say
 * them as the block's. @template {BindingBlock} B @param {B} block @param {object} [values] @returns {B | null} */
export function seenBlock(block, values = {}) {
  if (!boundField(block)) return block;
  const shown = /** @type {B} */ (projectBlock(block, /** @type {any} */ (values)));
  return shown === block ? null : shown;
}

/** Blocks to name or read as the canvas shows them, placeholders too, and no longer as fields.
 * @template {BindingBlock} B @param {readonly B[]} blocks @param {object} [values]
 * @param {import('../model/bound-display.js').FieldTitles} [fields] @returns {B[]} */
export const asShown = (blocks, values = {}, fields = undefined) => blocks.map((block) => {
  if (!boundField(block)) return block;
  return { ...displayBlock(block, /** @type {any} */ (values), fields), binding: undefined };
});

/** Blocks for the list of link targets: by the words the author sees, blank where a field has none yet.
 * @template {BindingBlock} B @param {readonly B[]} blocks @param {object} [values] @returns {B[]} */
export const asLinked = (blocks, values) => blocks.map((block) => seenBlock(block, values)
  ?? { ...block, heading: '', text: undefined, content: undefined });

/** The field types that fill this block, as its type contract says: words for a text, the link for a button. A list, a
 * form or a card set shows no field, so it takes none. @param {BindingBlock} block */
export function fillTypes(block, mode = undefined) {
  const contract = getTypeContract(block.type), types = compatibleTypes(block, mode);
  return contract ? types.filter((type) => /** @type {readonly unknown[]} */ (contract.bindingModes)
    .includes(MODES[type])) : types;
}

/** The mode a new binding names, or undefined where the block's type settles it.
 * @param {BindingBlock} block @param {DocField['type']} type */
export const fillMode = (block, type) => block.binding?.mode ?? (SETTLED.has(block.type) ? undefined : MODES[type]);

/** @param {BindingBlock} block */
function words(block) {
  if (block.type === 'heading') return headingWords(block);
  if (PARAGRAPHS.has(block.type)) return paragraphWords(block);
  return blockWords(block)?.text ?? block.text ?? block.content;
}

/** The block's own words, link or picture as a value for a field of `type`; undefined when it has none.
 * @param {BindingBlock} block @param {DocField['type']} type @returns {unknown} */
export function ownValue(block, type) {
  const mode = MODES[type];
  if (mode === 'media') {
    const src = figureSource(block);
    return acceptsFieldValue('image', src) ? { src, ...(typeof block.alt === 'string' && { alt: block.alt }) }
      : undefined;
  }
  if (mode === 'link') {
    const { href } = block;
    // Judged as Link URL judges it: a link no reader gets doesn't go into a field.
    return typeof href === 'string' && !fieldIssue('href', href) && acceptsFieldValue('url', href) ? href : undefined;
  }
  const own = mode ? words(block) : undefined;
  if (typeof own !== 'string' || !own.trim()) return undefined;
  if (mode === 'text') return own;
  return typeof block.text !== 'string' && paragraphRuns(block.content) ? block.content
    : portableParagraph([{ text: own }]);
}

/** A field value's plain words, '' for a picture, a number or none. @param {unknown} value */
export function valueWords(value) {
  if (typeof value === 'string') return value;
  const plain = value && typeof value === 'object' && !('src' in value)
    ? paragraphWords(/** @type {any} */ ({ type: 'paragraph', content: value })) : '';
  return typeof plain === 'string' ? plain : '';
}

/** The ops that leave the block with what its field showed, so readers see no change when it stops being filled. None
 * when the block already holds it. @param {BindingBlock} block @param {unknown} value */
export function keepOps(block, value) {
  const { id, type } = block, own = valueWords(value);
  const patch = (/** @type {Record<string, unknown>} */ set) =>
    Object.keys(set).length ? [{ op: 'patch-block', id, set }] : [];
  if (type === 'figure') {
    const picture = typeof value === 'string' ? { src: value } : /** @type {any} */ (value) ?? {};
    if (!isImageSrc(picture.src)) return [];
    const alt = typeof picture.alt === 'string' && picture.alt.trim() !== '' && picture.alt !== block.alt;
    return patch({ ...(picture.src !== figureSource(block) && { src: picture.src }),
      ...(alt && { alt: picture.alt }) });
  }
  if (!own.trim()) return [];
  if (type === 'action') return isActionHref(own) && own !== block.href ? patch({ href: own }) : [];
  const same = own === words(block);
  if (type === 'heading') return same ? [] : patch({ heading: own });
  if (type === 'quote' || type === 'callout') {
    return same ? [] : patch(patchSet(/** @type {any} */ (block), type === 'quote' ? 'quote' : 'body', own));
  }
  if (!PARAGRAPHS.has(type)) return [];
  if (typeof value === 'string' && type === 'paragraph') return same ? [] : patch({ text: own });
  const content = typeof value === 'string' ? portableParagraph([{ text: own }]) : value;
  if (!paragraphRuns(content) || (typeof block.text !== 'string'
    && JSON.stringify(content) === JSON.stringify(block.content))) return [];
  return [{ op: 'paragraph-content', id, set: { content } }];
}

/** Whether the block, once it stops, can't hold a field's words as they are: more than one paragraph, or formatting
 * past italic and links. @param {BindingBlock} block @param {unknown} value */
export const losesFormat = (block, value) => PARAGRAPHS.has(block.type) && typeof value === 'object'
  && valueWords(value).trim() !== '' && !paragraphRuns(value);

/** What a new field does with this block, said before the author makes one. @param {BindingBlock} block */
function moves(block) {
  const [type] = fillTypes(block), mode = MODES[type], own = type && ownValue(block, type) !== undefined;
  if (mode === 'link') return 'A field keeps a link that several buttons can use. '
    + (own ? 'This button’s link goes into the new field. Its words stay here.' : 'You add the link next.');
  if (mode === 'media') return 'A field keeps a picture that several blocks can show. '
    + (own ? 'This block’s picture goes into the new field.' : 'This block has no picture to put in it yet.');
  return mode ? 'A field keeps words that several blocks can show. '
    + (own ? 'This block’s words go into the new field and stay on the page.' : 'You write the words next.') : '';
}

/**
 * What the panel shows for the editor's current selection: one selected block, or nothing.
 * @param {{ section: { blocks: BindingBlock[] } | null, selected: string[], values?: Record<string, unknown> }} editor
 * @param {readonly DocField[]} [fields]
 * @returns {{ id: string, label: string, binding: string | null, compatibleTypes: string[] } | null}
 */
export function selectedBlock({ section, selected, values }, fields) {
  const block = selected.length === 1 ? section?.blocks.find(({ id }) => id === selected[0]) : undefined;
  if (!block) return null;
  const field = block.binding?.field, label = canvasLabel(displayBlock(block, values, fields));
  const held = block.binding && fields?.find(({ name }) => name === field)?.type;
  // A paragraph with formatted words on the page moves to a formatted field only, also when its binding names no mode.
  const types = fillTypes(block, block.binding?.mode ?? (held === 'portableDoc' ? 'rich' : undefined));
  // A block saved with a field its type doesn't take still names that field and can have it added back.
  if (block.binding) {
    for (const type of compatibleTypes(block, block.binding.mode)) {
      if (!types.includes(type) && (type === held || (!held && !types.length))) types.push(type);
    }
  }
  return { id: block.id, label, binding: typeof field === 'string' ? field : null, compatibleTypes: types };
}

/** The panel's sentence for a selected block with no field. @param {{ blocks: BindingBlock[] } | null} section
 * @param {string} id */
export function movesWords(section, id) {
  const block = section?.blocks.find((each) => each.id === id);
  return !block || block.binding ? '' : moves(block);
}

/** Stop filling's step, by the field's title, or in quotes when `fields` lacks it, as the panel names it.
 * @param {string} field @param {readonly DocField[]} fields */
export const stoppedLabel = (field, fields) =>
  `Stopped filling from ${fieldGone(field, fields) ? `“${field}”` : shortLabel(fieldTitle(field, fields))}`;
