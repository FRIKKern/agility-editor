// The standalone page saves field names, titles and types. It uses a binding fallback when one is present, and
// shares its placeholders and reader omissions across Web, Email and Terminal.
import { bindingFinding, fieldPath, isRecord, projectBlock } from './binding.js';
import { actionWords } from './block-words.js';
import { BLOCK_CONTRACTS } from './contracts.js';
import { imageName, isImageBlock } from './image-name.js';
import { fieldGone, GONE, goneText, goneWords } from './missing-field.js';
import { ownRecord } from './own-data.js';
import { actionUrlIssue } from './page-url.js';
import { shortLabel } from './short-label.js';

/** @typedef {import('./binding.js').BindingBlock} BindingBlock */
/** @typedef {import('./binding.js').DocValues} DocValues */
/** @typedef {import('./binding.js').DocSchema} DocSchema */
/** @typedef {import('./binding.js').FieldSchema} FieldSchema */
/** @typedef {readonly { name: string, title?: string }[]} FieldTitles */

const TYPES = /** @type {FieldSchema['type'][]} */ (['string', 'text', 'portableDoc', 'image', 'url', 'boolean',
  'number']);

/** @param {string} field @param {FieldTitles} [fields] */
export function fieldTitle(field, fields) {
  const title = fields?.find(({ name }) => name === field)?.title;
  return (typeof title === 'string' && title.replace(/[\s\p{Cc}\p{Bidi_Control}]+/gu, ' ').trim()) || field;
}

/** The display title, preserving raw paths for fields whose titles have yet to be set.
 * @param {string} field @param {FieldTitles} [fields] */
export function shortFieldTitle(field, fields) {
  const title = fieldTitle(field, fields);
  return title === field ? field : shortLabel(title);
}

/** The words a bound field with no value shows on every surface. @param {string} field @param {FieldTitles} [fields] */
export function noValueText(field, fields) {
  return `[${shortFieldTitle(field, fields)}: no value yet]`;
}

/** The field a block is bound to, or '' when it is not bound to a safe field path. @param {unknown} block */
export function boundField(block) {
  const field = ownRecord(ownRecord(block).binding).field;
  return typeof field === 'string' && fieldPath(field) ? field : '';
}

/**
 * The block as a surface shows it. Unbound: the block itself. Bound to a field with a value (or a binding fallback):
 * the value projected into the block, as `projectBlock` does. Bound with neither: a copy whose words (a heading's
 * `heading`, an action's `label`, and `text`; a figure's `alt` alone) are `noValueText(field)`. The stored picture or
 * link destination is omitted, so the block keeps its place, type, binding and a figure its caption.
 * @template {BindingBlock} B @param {B} block @param {DocValues} [doc] @param {FieldTitles} [fields] @returns {B}
 */
export function displayBlock(block, doc = {}, fields) {
  const field = boundField(block);
  if (!field) return block;
  const projected = projectBlock(block, doc);
  if (projected !== block) return /** @type {B} */ (projected);
  const words = fieldGone(field, fields) ? goneText(field) : noValueText(field, fields);
  if (block.type === 'figure' || block.type === 'image') {
    // A figure binds only in media mode: the field owns its picture and alt, the caption stays the figure's. No
    // surface shows the stored picture; the alt carries the words in the empty frame (`frameWords`).
    const next = { ...block, alt: words };
    for (const slot of ['src', 'child', 'content']) delete next[slot];
    return next;
  }
  const next = { ...block, text: words };
  if (block.type === 'heading' || typeof block.heading === 'string') next.heading = words;
  // Action copy fills both the drawn text and the label used by Email and the canvas group name.
  if (block.type === 'action' || block.type === 'link' || block.type === 'button') {
    next.label = words;
    if (block.binding.mode === undefined || block.binding.mode === 'link') delete next.href;
  }
  delete next.content;
  return next;
}

/**
 * The words in an empty image slot: its alt (including a bound field's placeholder) or a default.
 * A figure with a source leaves this slot to its picture or to the surface's source check.
 * @param {BindingBlock} block
 */
export function frameWords(block) {
  const { type, alt, content, child } = ownRecord(block);
  if ((type !== 'figure' && type !== 'image') || figureSource(block)) return '';
  const words = alt ?? ownRecord(content).alt ?? ownRecord(child).alt;
  return typeof words === 'string' && words.trim() ? words : 'No image yet';
}

/** Whether the block's binding fits the schema as the email checkpoint checks it: by the block's contract modes, when
 * it has a contract, else by the binding alone. @param {BindingBlock} block @param {DocSchema} schema */
function fits(block, schema) {
  const contract = Object.hasOwn(BLOCK_CONTRACTS, block.type)
    ? BLOCK_CONTRACTS[/** @type {keyof typeof BLOCK_CONTRACTS} */ (block.type)] : undefined;
  if (!contract) return !bindingFinding(block, schema, 'binding');
  const { mode } = block.binding;
  return contract.bindingModes.some((each) => (mode === undefined || mode === each) && !bindingFinding(
    { ...block, binding: { ...block.binding, mode: /** @type {any} */ (each) } }, schema, 'binding'));
}

/** @template {{ blocks?: unknown }} S @param {S} section @param {DocValues} [doc]
 * @param {FieldTitles} [fields] @returns {S} */
export function displaySection(section, doc = {}, fields) {
  if (!isRecord(section) || !Array.isArray(section.blocks)) return section;
  return { ...section, blocks: section.blocks.map((block) =>
    isRecord(block) ? displayBlock(/** @type {BindingBlock} */ (block), doc, fields) : block) };
}

/**
 * A document schema that names each field the section's blocks are bound to, typed as the first field type the
 * block takes in a binding mode its contract allows (an action binds only a link, so its field is a `url`). A
 * preview that checks bindings against a schema (the email checkpoint) can then read a bound block instead of
 * refusing the whole page; with no values, every field it names is empty.
 * @param {unknown} section @param {FieldTitles} [titles] @returns {DocSchema}
 */
export function displaySchema(section, titles) {
  /** @type {Map<string, FieldSchema>} */ const fields = new Map();
  const blocks = isRecord(section) && Array.isArray(section.blocks) ? section.blocks : [];
  for (const block of blocks) {
    const name = boundField(block);
    if (!name || fields.has(name)) continue;
    const title = fieldTitle(name, titles);
    const type = TYPES.find((each) => fits(block, { type: 'document', fields: [{ name, title, type: each }] }));
    if (type) fields.set(name, { name, title, type });
  }
  return { type: 'document', fields: [...fields.values()] };
}

// A value no field, fallback or placeholder holds: a slot `displayBlock` writes over it is the binding's.
const PROBE = '\u0000probe';
// A stand-in value, so a binding that has none yet still shows which slot its mode writes.
const VALUE = '\u0000value';

/**
 * Which of `slots` a binding owns: those `displayBlock` fills with words of its own, whatever the block stores. The
 * mode's target (a link's `href`, a text's `text`) is the binding's whether or not a value or fallback fills it yet;
 * the slots a no-value placeholder fills (an action's `label`) are the binding's while it has none. A slot it drops is
 * shown by no surface but stays the block's. An editor locks these, so it never keeps a second table of bound slots.
 * @param {BindingBlock} block @param {string[]} slots @returns {Set<string>}
 */
export function boundSlots(block, slots) {
  if (!boundField(block)) return new Set();
  const probed = { ...block, ...Object.fromEntries(slots.map((slot) => [slot, PROBE])) };
  const valued = { ...probed, binding: { ...probed.binding, fallback: VALUE } };
  const shown = /** @type {Record<string, unknown>[]} */ ([displayBlock(probed), displayBlock(valued)]);
  return new Set(slots.filter((slot) => shown.some((each) => typeof each[slot] === 'string' && each[slot] !== PROBE)));
}

/**
 * What a read-only preview draws for a saved section, and what parity reads, from one place so the two cannot drift:
 * the section through `displaySection` and a context with no values and a schema naming its bound fields.
 * @template {{ blocks?: unknown }} S @param {S} section @param {FieldTitles} [fields]
 * @returns {{ section: S, context: { doc: {}, schema: DocSchema } }}
 */
export function displayState(section, fields) {
  const context = { doc: {}, schema: displaySchema(section, fields) };
  return { section: displaySection(section, {}, fields), context };
}

const UNSEEN = 'Readers won’t see it.';
/** @param {unknown} value @returns {value is string} */
const filled = (value) => typeof value === 'string' && value.trim() !== '';

/** @param {BindingBlock} block */
export function figureSource(block) {
  const { src, child, content } = ownRecord(block);
  return [src, ownRecord(child).src, isRecord(content) ? ownRecord(content).src : content].find(filled);
}

/**
 * Why readers miss a block on the live page, Email and Terminal. Both messages are empty when readers see it.
 * `alone` names the block in a sentence of its own for the proof note.
 * @param {BindingBlock} block @param {DocValues} [doc] @param {FieldTitles} [fields]
 * @returns {{message: string, alone: string, kind?: 'empty-binding' | 'action-url'}}
 */
export function readerGap(block, doc = {}, fields) {
  const field = boundField(block);
  const projected = field ? projectBlock(block, doc) : block;
  if (field && (projected === block || (typeof projected.content === 'string' && !filled(projected.content)))) {
    // The panels put the field's title before `message`, as the canvas does: "Intro — No value yet."
    const gone = fieldGone(field, fields);
    const alone = gone ? goneWords(field, 'A block') : `${shortFieldTitle(field, fields)} has no value yet.`;
    return { message: `${gone ? GONE : 'No value yet'}. ${UNSEEN}`, alone: `${alone} ${UNSEEN}`,
      kind: 'empty-binding' };
  }
  if (block.type === 'action') {
    const issue = actionUrlIssue(projected.href);
    if (issue) {
      const label = [actionWords(block), block.label].find(filled);
      const name = label ? `Action “${shortLabel(label.trim())}”` : 'An action';
      const reason = issue === 'missing' ? 'has no URL yet' : 'has an invalid URL';
      const hint = issue === 'missing' ? 'No URL yet' : 'Invalid URL';
      return { message: `${hint}. ${UNSEEN}`, alone: `${name} ${reason}. ${UNSEEN}`, kind: 'action-url' };
    }
  }
  if (field) return { message: '', alone: '' };
  if (!isImageBlock(block) || figureSource(block)) return { message: '', alone: '' };
  const name = imageName(block, '');
  const named = name ? `“${name}”` : 'An image';
  return { message: `No picture yet. ${UNSEEN}`, alone: `${named} has no picture yet. ${UNSEEN}` };
}

/** @typedef {ReturnType<typeof readerGap> & { blockId: string, block: BindingBlock }} ReaderGap */

/**
 * What a reader surface (Email, Terminal) draws for a saved section: `displayState` of the section without the blocks
 * readers miss (`readerGap`), which are listed in `gaps` so the previews and checks can name them. The canvas keeps
 * them and their placeholders. The schema names the fields of every bound block, kept or not.
 * @template {{ blocks?: unknown }} S @param {S} section @param {FieldTitles} [fields]
 * @returns {ReturnType<typeof displayState<S>> & { gaps: ReaderGap[] }}
 */
export function readerState(section, fields) {
  /** @type {ReaderGap[]} */ const gaps = [];
  if (!isRecord(section) || !Array.isArray(section.blocks)) return { ...displayState(section, fields), gaps };
  const blocks = section.blocks.filter((block) => {
    const gap = isRecord(block) ? readerGap(/** @type {BindingBlock} */ (block), {}, fields) : undefined;
    if (gap?.message) gaps.push({ blockId: String(block.id), ...gap, block });
    return !gap?.message;
  });
  // The schema still names every bound field, so a preview names a left-out block by its field's title.
  const context = { doc: {}, schema: displaySchema(section, fields) };
  return { section: displaySection({ ...section, blocks }, {}, fields), context, gaps };
}
