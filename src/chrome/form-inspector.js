import { formBoxes, formPatch } from '../core/block-content.js';
import { boundField, fieldTitle } from '../model/bound-display.js';
import { cleanWords } from '../model/block-words.js';
import { inspectorField, inspectorGroup } from './inspector-field.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('./inspector-field.js').InspectorOptions} InspectorOptions */

/** @param {Document} doc @param {InspectorOptions} options */
export function createFormInspector(doc, options) {
  const { node, stack } = inspectorGroup(doc, 'form');
  /** @type {ReturnType<typeof makeBox>[]} */ let boxes = [];
  /** @type {Block | null} */ let current = null;
  let source = '';
  let locked = true;

  /** @param {ReturnType<typeof formBoxes>[number]} box */
  function makeBox(box) {
    const control = inspectorField(doc, box.name, box.label, options,
      { multiline: box.name === 'form-intro', binding: box.locked });
    control.input.value = box.value;
    if (box.required) control.input.required = true;
    return { ...box, control };
  }

  /** @param {Block | null} block @param {boolean} readOnly @param {FieldTitles} fields */
  function sync(block, readOnly, fields) {
    current = block;
    locked = readOnly;
    const values = block ? formBoxes(block, fields) : [];
    const bound = boundField(block);
    const next = JSON.stringify([block?.id, bound, values, block?.questions, block?.submit]);
    if (source !== next) {
      source = next;
      boxes = values.map(makeBox);
      const nodes = boxes.map(({ control }) => control.field);
      stack.replaceChildren(...nodes);
    }
    for (const box of boxes) box.control.lock(locked, box.locked && bound ? fieldTitle(bound, fields) : '');
  }

  function read() {
    /** @type {Record<string, string>} */ const words = {};
    let issues = 0;
    for (const box of boxes) {
      const value = cleanWords(box.control.input.value);
      const changed = !locked && !box.locked && value !== box.value;
      const invalid = changed && box.required && !value;
      issues += box.control.issue(invalid ? `${box.label} cannot be empty.` : '');
      if (changed && !invalid) words[box.name] = value;
    }
    return { set: current && formPatch(current, words), issues };
  }

  return { node, sync, read };
}
