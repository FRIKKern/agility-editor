import { boundField } from '../model/bound-display.js';
import { fieldPath } from '../model/binding.js';
import { fieldIssue } from '../model/doc-fields.js';
import { paragraphRuns } from '../model/paragraph-runs.js';
import { OpRefused } from '../ops/place.js';

/** @typedef {import('../model/doc-fields.js').DocField} Field */
/** @typedef {{ value?: unknown, created?: Field }} Slot */
/** @typedef {{ op: 'field-value', id: string, name: string, before: Slot, after: Slot }} ValueOp */
/** @typedef {{ op: 'paragraph-content', id: string, tone?: boolean, set:  Record<string, unknown> }} ParagraphOp */

/** Local history pairs a value change with the binding op in the same gesture. The value lives outside the layout.
 * @param {import('../model/types.js').Section} section @param {ValueOp | ParagraphOp} op */
export function applyFieldStep(section, op, local, replay) {
  const block = section.blocks.find(b => b.id === op.id);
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
  const tone = op.tone === true;
  if (tone ? !replay && (keys.length !== 1 || !['lead', 'body'].includes(String(op.set.tone)))
    : block.binding || keys.some(k => k !== 'text' && k !== 'content')
      || (!replay && !words))
    throw new OpRefused('field', 'Invalid paragraph edit');
  const next = { ...block }, set = {};
  for (const key of tone ? ['tone'] : ['text', 'content']) {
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
    const values = { ...editor.values };
    const [key] = fieldPath(name);
    if (Object.hasOwn(after, 'value')) values[key] = structuredClone(after.value);
    else delete values[key];
    if (before.created) editor.fields = editor.fields.filter(field => field.name !== name);
    if (after.created) editor.fields = [...(editor.fields ?? []), { ...after.created }];
    editor.values = values;
  }
}
