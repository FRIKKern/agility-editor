// The panel's field list through the author's steps: a field made with a block's words, Add field back, and the Undo
// and Redo of both.
import { MAX_DOC_FIELDS, fieldIssue } from '../model/doc-fields.js';
import { selectedBlock } from './filled-block.js';

/** @typedef {import('../model/doc-fields.js').DocField} DocField */

/** @param {import('./binding-mount.js').Editor} editor @param {DocField[]} fields the panel's own list, kept in step
 * @param {() => void} report tells the host @param {(id: string, field: string, label?: string) => boolean} bind */
export function followFields(editor, fields, report, bind) {
  /** Adds `field` and binds the block to it, as one step. @param {DocField} field @param {string} id */
  function addField(field, id, label = '') {
    const block = selectedBlock(editor, fields);
    if (fields.length >= MAX_DOC_FIELDS || block?.id !== id || !block.compatibleTypes.includes(field.type)
      || fieldIssue(fields, field)) return false;
    fields.push(field);
    // Reported before the bind, so the save its ops event starts carries the new field. One step: a refused
    // binding takes its new field back out. With no acceptor an apply settles at once (an acceptor refuses the
    // verb outright), so no pending apply can leave the field behind.
    report();
    if (bind(id, field.name, label)) return true;
    fields.pop();
    report();
    return false;
  }

  // Add field back binds a block that was bound already, so its Undo leaves the section bound as before and only the
  // list tells the two apart. The list follows that step here: steps are counted from the editor's ops events, and
  // capture on the editor runs before host bubble listeners, including inside a shadow root.
  let steps = 0;
  /** @type {{ field: DocField, step: number, undone: boolean }[]} */ let backs = [];
  /** @param {Event} event */
  const onStep = (event) => {
    if (event.target !== editor) return;
    const detail = /** @type {CustomEvent} */ (event).detail;
    for (const { op, before, after } of detail?.ops ?? []) {
      if (op !== 'field-value' || !(before.created || after.created)) continue;
      const { name } = before.created ?? after.created, at = fields.findIndex(field => field.name === name);
      if (after.created) fields.splice(at < 0 ? fields.length : at, Number(at >= 0), { ...after.created });
      else if (at >= 0) fields.splice(at, 1);
      report();
    }
    const side = detail?.history;
    steps += side === 'undo' ? -1 : 1;
    backs = backs.filter(({ undone }) => side || !undone);
    for (const back of backs) {
      const at = fields.findIndex(({ name }) => name === back.field.name);
      if (side === 'undo' && !back.undone && steps < back.step && at >= 0) fields.splice(at, 1);
      else if (side === 'redo' && back.undone && steps === back.step && at < 0) fields.push({ ...back.field });
      else continue;
      back.undone = !back.undone;
      report();
    }
  };
  editor.addEventListener('bp-agility:ops', onStep, true);
  /** @type {Map<string, DocField>} The title and type each field last had here. */
  const known = new Map();

  return {
    add: addField,
    /** The field comes back with the title and type it last had here, else titled by its name, as "Add field" makes it.
     * @param {string} id @param {string} name */
    addBack(id, name) {
      const types = selectedBlock(editor, fields)?.compatibleTypes ?? [];
      const last = known.get(name);
      const type = /** @type {DocField['type']} */ (types.includes(last?.type) ? last.type : types[0]);
      const field = { name, title: last?.title ?? name, type };
      if (addField(field, id, `Added field “${name}” back`)) backs.push({ field, step: steps, undone: false });
    },
    remember() { for (const field of fields) known.set(field.name, { ...field }); },
    destroy() { editor.removeEventListener('bp-agility:ops', onStep, true); },
  };
}
