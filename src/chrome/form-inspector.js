import { arrangeQuestions, formBoxes, formPatch, questionId } from '../core/block-content.js';
import { boundField } from '../model/bound-display.js';
import { cleanWords } from '../model/block-words.js';
import { formQuestions } from '../model/form-words.js';
import { createChromeButton } from './button.js';
import { COLUMNS, inspectorField, inspectorGroup } from './inspector-field.js';
import { inspectorRows, rowsLine } from './inspector-rows.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('./inspector-field.js').InspectorOptions} InspectorOptions */
/** @typedef {ReturnType<typeof formBoxes>[number]} FormBox */
/** @typedef {FormBox & { control: ReturnType<typeof inspectorField> }} Box */
/** @typedef {import('./inspector-rows.js').Row & { index?: number, ask: Box, example: Box, id: string }} QuestionRow */

const LAST = 'A form keeps at least one question.';
const NOT_A_LIST = 'You can’t add questions to this form. What is stored in their place isn’t a list. '
  + 'It stays as it is.';
/** The boxes of a question that has no words yet. @type {FormBox[]} */
const NEW = [{ name: 'form-label-new', label: 'Blank question', value: '', required: true },
  { name: 'form-placeholder-new', label: 'Blank question example', value: '' }];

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
  const note = rowsLine(doc), reason = rowsLine(doc, LAST);
  note.dataset.slot = 'agility-form-note';
  note.setAttribute('aria-live', 'polite');
  /** @type {ReturnType<typeof inspectorRows<QuestionRow>>} */
  const rows = inspectorRows(doc, { node, items, add, note, noun: 'question', whole: 'form',
    typing: '[data-block-type=form] :is(input, textarea)', options, make: () => makeRow(), blank, controls, follow,
    locked: () => locked });
  /** @type {ReturnType<typeof makeBox>[]} */ let boxes = [];
  /** @type {Block | null} */ let current = null;
  /** @type {number[]} */ let indices = [];
  /** The questions as they are stored. @type {{ index: number, values: FormBox[] }[]} */ let asked = [];
  let source = '', shape = '', stored = '', pending = '', bound = '', edited = '';
  /** @type {string[]} */ let written = [];
  /** The questions that the rows stand on, and whether the author has changed them here. Then they stay as they are
   * when somebody else changes them. @type {any} */ let questions;
  let mine = false;
  /** Whether somebody else has changed the questions since. */
  const older = () => textOf(questions) !== stored;
  /** They have, and the author has taken their own change back. */
  const behind = () => !mine && older();
  let again = () => {};
  const frameOf = (/** @type {Block | null} */ block) => JSON.stringify([block?.id, boundField(block)]);
  const textOf = (/** @type {unknown} */ value) => JSON.stringify(value) ?? '';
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

  /** The box shows what is stored now, or what the author has written and isn't stored.
   * @param {ReturnType<typeof makeBox>} box @param {FormBox} next */
  function take(box, next) {
    const { input } = box.control, said = words(box);
    input.name = next.name;
    if (box.value !== next.value && input.value !== next.value && (said === box.value || said === next.value))
      input.value = next.value;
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
    // As stored now: it can come in while the author writes.
    rows.hold(locked, Array.isArray(current?.questions ?? []) ? '' : NOT_A_LIST);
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

  /** The rows, one by one, stand on what is stored. */
  function settle() {
    let at = 0;
    return (/** @type {QuestionRow} */ row) => {
      const { index, values: [ask, example] } = asked[at++];
      row.index = index;
      take(row.ask, ask);
      take(row.example, example);
    };
  }

  function follow(/** @type {boolean} */ inside) {
    if (!current || !(inside ? older() && pending === stored : behind())) return;
    if (inside) {
      // The author wrote what somebody else did, and went on. If the first words come back now, they are the author's.
      [questions, indices] = [current.questions, asked.map(({ index }) => index)];
      rows.all.filter((row) => !blank(row)).forEach(settle());
    } else again();
    options.refresh();
  }

  /** @param {Block | null} block @param {boolean} readOnly @param {FieldTitles} fields */
  function sync(block, readOnly, fields) {
    again = () => sync(block, readOnly, fields);
    [current, locked, titles, bound] = [block, readOnly, fields, boundField(block)];
    const values = block ? formBoxes(block, fields) : [];
    const next = JSON.stringify([block?.id, bound, values, block?.questions]);
    if (source !== next || (behind() && !node.contains(doc.activeElement))) {
      asked = formQuestions(block).map(({ index }) => ({ index, values: ['label', 'placeholder'].map((part) =>
        /** @type {FormBox} */ (values.find(({ name }) => name === `form-${part}-${index}`))) }));
      const own = values.filter(({ name }) => !/-\d+$/.test(name));
      const frame = frameOf(block), list = textOf(block?.questions);
      const old = textOf(questions), theirs = list !== old && list !== pending, other = frame !== shape;
      if (other || !(theirs && mine))
        [questions, indices] = [block?.questions, asked.map(({ index }) => index)];
      // As in a list, the rows are made again only for another form or a change from elsewhere.
      const make = () => { rows.all = asked.map(({ index, values }) => makeRow(index, values)); };
      if (other) {
        boxes = own.map(makeBox);
        make();
        const [title, intro, send] = boxes.map(({ control }) => control.field);
        stack.replaceChildren(...send ? [title, intro, items, note, add.host, send] : []);
        rows.draw();
      } else {
        boxes.forEach((box, i) => take(box, own[i]));
        if (theirs && !mine) {
          make();
          rows.draw();
        } else if (list !== old && !theirs) rows.adopt(settle());
      }
      [source, shape, stored] = [next, frame, list];
    }
    rows.landed();
    controls();
  }

  /** The words of a box, when they have changed and may be stored. @param {ReturnType<typeof makeBox>} box
   * @param {string} name */
  function change(box, name) {
    const value = words(box), changed = !box.locked && value !== box.value;
    const invalid = changed && Boolean(box.required) && !value;
    if (changed && value) {
      edited ||= name;
      written.push(value);
    }
    return { value, own: changed, changed: changed && !invalid,
      issues: box.control.issue(invalid ? `${name} cannot be empty.` : '') };
  }

  function read() {
    /** @type {Record<string, string>} */ const said = {};
    /** Also what can't be applied. @type {Record<string, string>} */ const tried = {};
    /** @type {string[]} */ const left = [];
    /** @type {(number | object)[]} */ const order = [];
    let issues = 0, count = 0, asked = false;
    edited = '';
    written = [];
    for (const box of boxes) {
      const { value, own, changed, issues: found } = change(box, box.label);
      issues += found;
      if (own) tried[box.name] = value;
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
      asked ||= asks.own || eg.own;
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
    if (!current) return { set: {}, issues: 0, level: true, mine: [] };
    const on = { ...current, questions }, set = formPatch(on, said);
    if (order.length !== indices.length || order.some((each, i) => each !== indices[i])) {
      set.questions = arrangeQuestions(/** @type {unknown[]} */ (set.questions ?? questions ?? []), order);
    }
    mine = asked || Boolean(set.questions);
    pending = textOf(set.questions) || 'none';
    rows.say(left, Boolean(set.questions));
    return { set, issues, level: !behind(),
      mine: [...Object.keys(formPatch(on, tried)), ...mine ? ['questions'] : []] };
  }

  return { node, sync, read, edited: () => edited, written: () => written,
    /** Puts back what is stored in one box. @param {Element} input */
    putBack(input) {
      const box = [...boxes, ...rows.all.flatMap(({ ask, example }) => [ask, example])]
        .find(({ control }) => control.input === input);
      if (box) box.control.input.value = box.value;
    },
    /** Whether its boxes can stand for `block` as it is now. @param {Block} block */
    fits: (block) => frameOf(block) === shape };
}
