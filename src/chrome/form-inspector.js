import { arrangeQuestions, formBoxes, formPatch, questionId } from '../core/block-content.js';
import { boundField } from '../model/bound-display.js';
import { cleanWords } from '../model/block-words.js';
import { formQuestions } from '../model/form-words.js';
import { createChromeButton } from './button.js';
import { COLUMNS, inspectorField, inspectorGroup } from './inspector-field.js';
import { inspectorRows } from './inspector-rows.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('./inspector-field.js').InspectorOptions} InspectorOptions */
/** @typedef {ReturnType<typeof formBoxes>[number]} FormBox */
/** @typedef {FormBox & { control: ReturnType<typeof inspectorField> }} Box */
/** @typedef {import('./inspector-rows.js').Row & { index?: number, ask: Box, example: Box, id: string }} QuestionRow */

const LAST = 'A form keeps at least one question.';
/** The boxes of a question that has no words yet. @type {FormBox[]} */
const NEW = [{ name: 'form-label-new', label: 'Blank question', value: '', required: true },
  { name: 'form-placeholder-new', label: 'Blank question example', value: '' }];
let nextReasonId = 0;

/** A form's own words, and its questions, which are added, moved and removed as a list's items are.
 * @param {Document} doc @param {InspectorOptions} options */
export function createFormInspector(doc, options) {
  const { node, stack } = inspectorGroup(doc, 'form');
  const items = doc.createElement('div');
  // The form's own boxes stand in columns, and so do the questions, over the whole width.
  items.style.cssText = `${COLUMNS};grid-column:1/-1;gap:var(--agility-gap-m, calc(var(--ui-spacing)*4))`;
  const add = createChromeButton(doc, 'Add question', () => rows.addAfter(rows.length - 1));
  Object.assign(add.slot.dataset, { variant: 'outline', size: 'sm' });
  add.slot.style.cssText = 'grid-column:1/-1;justify-self:start';
  const [note, reason] = ['', LAST].map((text) => {
    const line = doc.createElement('p');
    line.textContent = text;
    line.style.cssText = 'grid-column:1/-1;margin:0;color:var(--ui-foreground)';
    return line;
  });
  note.dataset.slot = 'agility-form-note';
  note.setAttribute('aria-live', 'polite');
  reason.id = `agility-last-question-${++nextReasonId}`;
  /** @type {ReturnType<typeof inspectorRows<QuestionRow>>} */
  const rows = inspectorRows(doc, { node, items, add, note, noun: 'question', whole: 'form',
    typing: '[data-block-type=form] :is(input, textarea)', options, make: () => makeRow(), blank, controls,
    locked: () => locked });
  /** @type {ReturnType<typeof makeBox>[]} */ let boxes = [];
  /** @type {Block | null} */ let current = null;
  /** @type {number[]} */ let indices = [];
  let source = '', shape = '', stored = '', pending = '', bound = '';
  /** @type {import('./block-inspector-kept.js').Written[]} */ let written = [];
  let locked = true;
  /** @type {FieldTitles} */ let titles;

  /** @param {FormBox} box */
  function makeBox(box) {
    const control = inspectorField(doc, box.name, box.label, options,
      { multiline: box.name === 'form-intro', binding: box.locked });
    control.input.value = box.value;
    if (box.required) control.input.required = true;
    return { ...box, control };
  }

  /** The box shows what is stored now. @param {ReturnType<typeof makeBox>} box @param {FormBox} next */
  function take(box, next) {
    const { input } = box.control;
    input.name = next.name;
    if (box.value !== next.value && input.value !== next.value) input.value = next.value;
    Object.assign(box, next);
  }

  /** @param {number} [index] in the stored questions; a new one has none @param {FormBox[]} [values]
   * @returns {QuestionRow} */
  function makeRow(index, values = NEW) {
    const [ask, example] = values.map(makeBox), node = doc.createElement('div');
    node.style.cssText = 'display:grid;gap:var(--agility-gap-s, calc(var(--ui-spacing)*2))';
    node.append(ask.control.field, example.control.field);
    const row = { index, ask, example, node, box: ask.control, label: '', id: '' };
    rows.actions(row);
    for (const { control } of [ask, example]) rows.onEnter(row, /** @type {HTMLInputElement} */ (control.input));
    return row;
  }
  const words = (/** @type {ReturnType<typeof makeBox>} */ box) => cleanWords(box.control.input.value);
  /** One that is stored is never blank: it has an id, and maybe choices.
   * @param {ReturnType<typeof makeRow>} row */
  function blank({ index, ask, example }) { return index === undefined && !words(ask) && !words(example); }

  function controls() {
    for (const { control, locked: own } of boxes) control.lock(locked, own ? bound : '', titles);
    for (const { ask, example } of rows.all) for (const { control } of [ask, example]) control.lock(locked);
    rows.hold(locked);
    holdLast();
  }

  /** The last question stays, and says why as Delete block does. An example alone is no question. */
  function holdLast() {
    const [only, more] = rows.all.filter(({ index, ask }) => index !== undefined || words(ask));
    for (const row of rows.all) {
      const { host, slot, setDisabled } = row.remove, last = !locked && !more && row === only;
      host.toggleAttribute('focusable-when-disabled', last);
      setDisabled(locked || last);
      if (last) slot.setAttribute('aria-describedby', reason.id);
      else slot.removeAttribute('aria-describedby');
      if (last && !row.node.contains(reason)) row.node.append(reason);
    }
    if (locked || more || !only) reason.remove();
  }

  /** @param {Block | null} block @param {boolean} readOnly @param {FieldTitles} fields */
  function sync(block, readOnly, fields) {
    [current, locked, titles, bound] = [block, readOnly, fields, boundField(block)];
    const values = block ? formBoxes(block, fields) : [];
    const next = JSON.stringify([block?.id, bound, values, block?.questions]);
    if (source !== next) {
      const asked = formQuestions(block).map(({ index }) => ({ index, values: ['label', 'placeholder'].map((part) =>
        /** @type {FormBox} */ (values.find(({ name }) => name === `form-${part}-${index}`))) }));
      const own = values.filter(({ name }) => !/-\d+$/.test(name));
      const frame = JSON.stringify([block?.id, bound]), list = JSON.stringify(block?.questions) ?? '';
      // As in a list, the rows are made again only for another form or a change from elsewhere.
      if (frame !== shape || (list !== stored && list !== pending)) {
        boxes = own.map(makeBox);
        rows.all = asked.map(({ index, values }) => makeRow(index, values));
        const [title, intro, send] = boxes.map(({ control }) => control.field);
        stack.replaceChildren(...send ? [title, intro, items, note, add.host, send] : []);
        rows.draw();
      } else {
        boxes.forEach((box, i) => take(box, own[i]));
        let at = 0;
        if (list !== stored) rows.adopt((row) => {
          const { index, values: [ask, example] } = asked[at++];
          row.index = index;
          take(row.ask, ask);
          take(row.example, example);
        });
      }
      [source, shape, stored, indices] = [next, frame, list, asked.map(({ index }) => index)];
    }
    rows.landed();
    controls();
  }

  /** The words of a box, when they have changed and may be stored. @param {ReturnType<typeof makeBox>} box
   * @param {string} name */
  function change(box, name) {
    const value = words(box), changed = !locked && !box.locked && value !== box.value;
    const invalid = changed && Boolean(box.required) && !value;
    if (changed && value) {
      written.push({ label: name, words: value });
    }
    return { value, changed: changed && !invalid,
      issues: box.control.issue(invalid ? `${name} cannot be empty.` : '') };
  }

  function read() {
    /** @type {Record<string, string>} */ const said = {};
    /** @type {string[]} */ const left = [];
    /** @type {(number | object)[]} */ const order = [];
    let issues = 0, count = 0;
    written = [];
    for (const box of boxes) {
      const { value, changed, issues: found } = change(box, box.label);
      issues += found;
      if (changed) said[box.name] = value;
    }
    for (const row of rows.all) {
      const { index, ask, example } = row, empty = blank(row);
      const name = empty ? `Blank question ${left.length + 1}` : `Question ${++count}`;
      if (rows.call(row, name)) {
        ask.control.nameField(name);
        example.control.nameField(`${name} example`);
      }
      const asks = change(ask, name), eg = change(example, `${name} example`);
      issues += asks.issues;
      if (empty) left.push(name);
      else if (index !== undefined) {
        order.push(index);
        if (asks.changed) said[ask.name] = asks.value;
        if (eg.changed) said[example.name] = eg.value;
      } else {
        if (!asks.value) issues += ask.control.issue(`${name} cannot be empty.`);
        row.id ||= questionId(current?.id ?? '');
        order.push({ id: row.id, type: 'text', prompt: asks.value, ...eg.value && { placeholder: eg.value } });
      }
    }
    holdLast();
    if (!current || locked) return { set: {}, issues: 0 };
    const set = formPatch(current, said);
    if (order.length !== indices.length || order.some((each, i) => each !== indices[i])) {
      set.questions = arrangeQuestions(/** @type {unknown[]} */ (set.questions ?? current.questions ?? []), order);
    }
    pending = JSON.stringify(set.questions) ?? '';
    rows.say(left, Boolean(set.questions));
    return { set, issues };
  }

  return { node, sync, read, edited: () => written[0]?.label ?? '', written: () => written };
}
