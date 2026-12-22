// A filled block as the author sees it, what of a block goes into a field, and what the block keeps when it stops: its
// words, a button's link or a picture. The panel "Fill from a field" and its steps (field-flow.js) ask here.
import { fieldIssue, patchSet } from '../core/block-content.js';
import { canvasLabel, shortLabel } from '../model/block-name.js';
import { blockWords, headingWords, paragraphWords } from '../model/block-words.js';
import { acceptsFieldValue, projectBlock } from '../model/binding.js';
import { boundField, displayBlock, fieldTitle, figureSource } from '../model/bound-display.js';
import { compatibleTypes } from '../model/doc-fields.js';
import { fieldGone } from '../model/missing-field.js';
import { paragraphRuns, portableParagraph } from '../model/paragraph-runs.js';
import { liveReaderBlock } from '../model/reader-words.js';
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

/** The mode a new binding names, or undefined where the block's type settles it.
 * @param {BindingBlock} block @param {DocField['type']} type */
export const fillMode = (block, type) => block.binding?.mode ?? (SETTLED.has(block.type) ? undefined : MODES[type]);

/** A field value's plain words as the page shows them, '' for a picture, a number or none. The shared reader puts a
 * space after each paragraph to keep them apart; the last one's is on no page. @param {unknown} value */
export function valueWords(value) {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object' || 'src' in value) return '';
  const runs = paragraphRuns(value);
  if (runs) return runs.map(({ text }) => text).join('');
  const plain = paragraphWords(/** @type {any} */ ({ type: 'paragraph', content: value }));
  return typeof plain === 'string' ? plain.trimEnd() : '';
}

/** @param {BindingBlock} block */
function words(block) {
  if (block.type === 'heading') return headingWords(block);
  // A paragraph's empty text is its own; a quote or callout with none shows its content.
  const source = PARAGRAPHS.has(block.type) ? block.text ?? block.content : block.text || block.content;
  if (source && typeof source === 'object') return valueWords(source);
  if (PARAGRAPHS.has(block.type)) return paragraphWords(block);
  return blockWords(block)?.text ?? block.text ?? block.content;
}

/** Whether words are more than a plain paragraph: italic, a link, or a shape past one. @param {unknown} value */
function formatted(value) {
  const runs = paragraphRuns(value);
  return !runs || runs.some(({ italic, href }) => italic || href);
}

/** What the block shows, as a value for a field of `type`, whole where the field can hold it.
 * @param {BindingBlock} block @param {DocField['type']} type
 * @returns {{ value?: unknown, format?: boolean }} `format`: whether formatting stays behind */
function valueFor(block, type) {
  const mode = MODES[type];
  if (block.type === 'action' || block.type === 'button' || block.type === 'link') {
    // A field fills the link, whichever text type it has. Judged as Link URL judges it: one no reader gets stays out.
    const { href } = block, fits = mode === 'link' || mode === 'text';
    return fits && typeof href === 'string' && !fieldIssue('href', href) && acceptsFieldValue(type, href)
      ? { value: href } : {};
  }
  if (mode === 'media') {
    const src = figureSource(block);
    return acceptsFieldValue('image', src)
      ? { value: { src, ...(typeof block.alt === 'string' && { alt: block.alt }) } } : {};
  }
  // A list, a form or a card set shows no field's words.
  const own = getTypeContract(block.type)?.bindingModes.length === 0 ? '' : words(block);
  if ((mode !== 'text' && mode !== 'rich') || typeof own !== 'string' || !own.trim()) return {};
  const source = block.text ?? block.content, rich = typeof source === 'object';
  if (mode === 'rich' && rich && acceptsFieldValue('portableDoc', source)) return { value: source };
  return { value: mode === 'text' ? own : portableParagraph([{ text: own }]),
    format: rich && PARAGRAPHS.has(block.type) && formatted(source) };
}

/** What goes along when a block as the author sees it (`seenBlock`) is filled from a field of `type`, and what is lost:
 * `format`, or `all` when the field can't hold what readers get from the block now.
 * @param {BindingBlock | null} seen @param {DocField['type']} type
 * @returns {{ value?: unknown, lost: '' | 'format' | 'all' }} */
export function carry(seen, type) {
  if (!seen) return { lost: '' };
  const { value, format } = valueFor(seen, type);
  if (value !== undefined) return { value, lost: format ? 'format' : '' };
  return { lost: liveReaderBlock(/** @type {any} */ ({ ...seen, binding: undefined })) ? 'all' : '' };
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
 * past italic and links. What it already stores it holds. @param {BindingBlock} block @param {unknown} value */
export const losesFormat = (block, value) => PARAGRAPHS.has(block.type) && typeof value === 'object'
  && valueWords(value).trim() !== '' && !paragraphRuns(value)
  && (block.text != null || JSON.stringify(value) !== JSON.stringify(block.content));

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
  const types = block.type === 'cards' || block.type === 'divider' ? [] : compatibleTypes(block, block.binding?.mode);
  return { id: block.id, label, binding: typeof field === 'string' ? field : null, compatibleTypes: types };
}

/** Stop filling's step, by the field's title, or in quotes when `fields` lacks it, as the panel names it.
 * @param {string} field @param {readonly DocField[]} fields */
export const stoppedLabel = (field, fields) =>
  `Stopped filling from ${fieldGone(field, fields) ? `“${field}”` : shortLabel(fieldTitle(field, fields))}`;
