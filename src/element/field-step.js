import { boundField } from '../model/bound-display.js';
import { fieldPath } from '../model/binding.js';
import { docFields, fieldIssue } from '../model/doc-fields.js';
import { withFieldSlot } from '../model/field-slot.js';
import { paragraphRuns } from '../model/paragraph-runs.js';
import { storedWords } from '../model/word-keys.js';
import { FILLED } from '../ops/kept-value.js';
import { OpRefused } from '../ops/place.js';

/** @typedef {import('../model/doc-fields.js').DocField} Field */
/** @typedef {import('../model/field-slot.js').FieldSlot & { created?: Field }} Slot */
/** `own`: the slots hold the field's own value. A step that a tab kept from an older editor has none, and holds all
 * of what stood under the first part of the field's name.
 * @typedef {{ op: 'field-value', id: string, name: string, own?: true, before: Slot, after: Slot }} ValueOp */
/** @typedef {{ op: 'paragraph-content', id: string, tone?: boolean, set:  Record<string, unknown> }} ParagraphOp */
/** What the field showed, written in the block right after its binding is cleared (../ops/kept-value.js).
 * @typedef {{ op: 'keep-value', id: string, set: Record<string, unknown> }} KeepOp */

/** The steps `applyFieldStep` takes. */
export const FIELD_STEPS = ['field-value', 'paragraph-content', 'keep-value'];

/** Local history pairs a value change with the binding op in the same gesture. The value lives outside the layout.
 * @param {import('../model/types.js').Section} section @param {ValueOp | ParagraphOp | KeepOp} op */
export function applyFieldStep(section, op, local, replay) {
  const block = section.blocks.find(b => b.id === op.id);
  if (op.op === 'keep-value') {
    // A locked block can stop being filled, so it can keep what it showed too.
    if (!local || !block) throw new OpRefused('unsupported-op', 'Local edit only');
    if (block.binding || Object.keys(op.set).some(key => !FILLED.includes(key)))
      throw new OpRefused('field', 'Invalid kept value');
    return replaceSlots(section, block, op, FILLED);
  }
  if (!local || !block || block.readOnly || block.locked) throw new OpRefused('unsupported-op', 'Local edit only');
  if (op.op === 'field-value') {
    if (boundField(block) !== op.name || !fieldPath(op.name) || !op.before || !op.after
      || [op.before, op.after].some(slot =>
      slot.created && (slot.created.name !== op.name || fieldIssue([], slot.created))))
      throw new OpRefused('field', 'Invalid document field');
    return { section, inverse: { ...op, before: op.after, after: op.before } };
  }
  if (block.type !== 'paragraph' && block.type !== 'rich-text')
    throw new OpRefused('block', 'Select a paragraph');
  const keys = Object.keys(op.set), { text } = op.set;
  // Its words stand in one of the two: formatted, or plain, as from the panel over a form's (../chrome/words-gone.js).
  const words = 'text' in op.set ? !('content' in op.set) && typeof text === 'string' && text.trim()
    : paragraphRuns(op.set.content)?.some(run => run.text.trim());
  const tone = op.tone === true, slots = ['text', 'content'];
  // Only a title drawn as the words may be cleared. Undo names it to put the original words back.
  if (keys.includes('title') && (replay ? typeof op.set.title === 'string'
    : op.set.title === '' && storedWords(block, 'text').key === 'title')) slots.push('title');
  if (tone ? !replay && (keys.length !== 1 || !['lead', 'body'].includes(String(op.set.tone)))
    : block.binding || keys.some(k => !slots.includes(k)) || (!replay && !words))
    throw new OpRefused('field', 'Invalid paragraph edit');
  return replaceSlots(section, block, op, tone ? ['tone'] : slots);
}

/** The block with `slots` as `op.set` has them, and without those it leaves out. */
function replaceSlots(section, block, op, slots) {
  const next = { ...block }, set = {};
  for (const key of slots) {
    if (Object.hasOwn(block, key)) set[key] = block[key];
    if (Object.hasOwn(op.set, key)) next[key] = op.set[key];
    else delete next[key];
  }
  return { section: { ...section, blocks: section.blocks.map(b => b === block ? next : b) },
    inverse: { ...op, set } };
}

/** Apply accepted field deltas before observers see the editor's ops event, including Undo and Redo. */
export function settleFieldSteps(editor, detail) {
  for (const op of detail.ops) {
    if (op.op !== 'field-value') continue;
    const { name, before, after } = op;
    const path = fieldPath(name);
    const values = withFieldSlot(editor.values ?? {}, op.own ? path : path.slice(0, 1), after);
    // An app that gives no list lacks none of the fields its blocks are filled from, also after one is made here.
    const list = editor.fields ?? (after.created && docFields(null, editor.section));
    const others = list?.filter(field => field.name !== name);
    if (before.created) editor.fields = others;
    if (after.created) editor.fields = [...others, { ...after.created }];
    editor.values = values;
  }
}

/** The field that `ops` fill a block from and that neither they nor `fields` have. A field made from anything but a
 * paragraph, or brought back, isn't in its step. Without a list nobody knows.
 * @param {readonly { name: string }[] | undefined} fields @param {any[]} ops @returns {string | undefined} */
export function unknownField(fields, ops) {
  if (!fields) return undefined;
  const names = new Set(fields.map(({ name }) => name));
  for (const op of ops) {
    if (op.op !== 'field-value') continue;
    if (op.before.created) names.delete(op.name);
    if (op.after.created) names.add(op.name);
  }
  const fills = ops.map(op => (op.op === 'set-block-binding' ? op.field : op.block?.binding?.field));
  return fills.find(name => typeof name === 'string' && !names.has(name));
}
