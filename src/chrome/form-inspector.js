import { arrangeQuestions, formBoxes, formPatch, questionId, textQuestion } from '../core/block-content.js';
import { boundField } from '../model/bound-display.js';
import { cleanWords } from '../model/block-words.js';
import { formQuestions } from '../model/form-words.js';
import { createChromeButton } from './button.js';
import { inspectorField, inspectorGroup } from './inspector-field.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('./inspector-field.js').InspectorOptions} InspectorOptions */
/** @typedef {ReturnType<typeof formBoxes>[number]} FormBox */

const HOLD = 'data-inspector-hold', GAP = 'var(--agility-gap-s, calc(var(--ui-spacing)*2))';
const LAST = 'A form keeps at least one question.';
/** The boxes of a question that has no words yet. @type {FormBox[]} */
const NEW = [{ name: 'form-label-new', label: '', value: '', required: true },
  { name: 'form-placeholder-new', label: '', value: '' }];

/** A form's own words, and its questions as a list has its items (list-inspector.js): added, moved and removed. Each
 * of those is applied at once, so each is one Undo.
 * @param {Document} doc @param {InspectorOptions} options */
export function createFormInspector(doc, options) {
  const { refresh, submit = () => false } = options;
  const { node, stack } = inspectorGroup(doc, 'form');
  const region = doc.createElement('div');
  region.style.cssText = 'display:grid;gap:var(--agility-gap-m, calc(var(--ui-spacing)*4))';
  const add = createChromeButton(doc, 'Add question', () => { submit(); addAfter(rows.length - 1); });
  Object.assign(add.slot.dataset, { variant: 'outline', size: 'sm' });
  const note = doc.createElement('p');
  note.dataset.slot = 'agility-form-note';
  note.setAttribute('aria-live', 'polite');
  note.style.cssText = 'margin:0;color:var(--ui-foreground)';
  /** @type {ReturnType<typeof makeBox>[]} */ let boxes = [];
  /** @type {ReturnType<typeof makeRow>[]} */ let rows = [];
  /** @type {Block | null} */ let current = null;
  let source = '', shape = '', stored = '', pending = '', bound = '';
  let locked = true;
  /** @type {FieldTitles} */ let titles;

  // A press on a button from a box applies after its click, as in a list: the canvas above could move the button away.
  /** @type {Element | null} */ let held = null;
  node.addEventListener('pointerdown', (event) => {
    held?.removeAttribute(HOLD);
    const at = doc.activeElement, typing = at?.matches('input, textarea') && node.contains(at);
    held = typing ? /** @type {Element} */ (event.target).closest('ui-button') : null;
    held?.setAttribute(HOLD, '');
  }, true);
  node.addEventListener('click', () => {
    if (!held) return;
    held.removeAttribute(HOLD);
    held = null;
    submit();
  });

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

  /** @param {number} [index] in the stored questions; a new one has none @param {FormBox[]} [values] */
  function makeRow(index, values = NEW) {
    const [label, example] = values.map(makeBox), part = doc.createElement('div'), actions = doc.createElement('div');
    part.style.cssText = `display:grid;gap:${GAP}`;
    actions.style.cssText = `display:flex;flex-wrap:wrap;gap:${GAP}`;
    const [up, down, remove] = [['Move up', -1], ['Move down', 1], ['Remove', 0]].map(([name, by]) => {
      const button = createChromeButton(doc, `${name}`, () => { move(row, Number(by)); });
      Object.assign(button.slot.dataset, { variant: 'ghost', size: 'sm' });
      actions.append(button.host);
      return button;
    });
    // In reach also when it is the last question, so that its reason is read.
    remove.host.setAttribute('focusable-when-disabled', '');
    part.append(label.control.field, example.control.field, actions);
    const row = { index, label, example, part, up, down, remove, id: '' };
    // As in a list, Enter applies and opens the next question, and on a blank one it takes that away.
    part.addEventListener('keydown', (event) => {
      const at = /** @type {HTMLInputElement} */ (event.target);
      if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 || event.metaKey || event.ctrlKey
        || !at.matches('input') || at.readOnly) return;
      event.preventDefault();
      event.stopPropagation();
      if (blank(row)) return move(row, 0);
      submit();
      addAfter(rows.indexOf(row));
    }, true);
    return row;
  }
  const words = (/** @type {ReturnType<typeof makeBox>} */ box) => cleanWords(box.control.input.value);
  const blank = (/** @type {ReturnType<typeof makeRow>} */ { index, label, example }) =>
    index === undefined && !words(label) && !words(example);

  /** @param {number} at */
  function addAfter(at) {
    const row = makeRow();
    rows.splice(at + 1, 0, row);
    region.replaceChildren(...rows.map(({ part }) => part));
    row.label.control.input.focus();
    refresh();
  }

  /** Words that wait are a step of their own, before this one. @param {ReturnType<typeof makeRow>} row
   * @param {number} by 0 takes it out */
  function move(row, by) {
    submit();
    const from = rows.indexOf(row);
    if (from < 0) return;
    rows.splice(from, 1);
    if (by) rows.splice(from + by, 0, row);
    region.replaceChildren(...rows.map(({ part }) => part));
    refresh();
    if (by) {
      const [same, other] = by < 0 ? [row.up, row.down] : [row.down, row.up];
      (same.slot.hasAttribute('data-disabled') ? other.slot : same.slot).focus();
    } else (rows[Math.min(from, rows.length - 1)]?.label.control.input ?? add.slot).focus();
    submit();
  }

  /** @param {Block | null} block @param {boolean} readOnly @param {FieldTitles} fields */
  function sync(block, readOnly, fields) {
    [current, locked, titles, bound] = [block, readOnly, fields, boundField(block)];
    const values = block ? formBoxes(block, fields) : [];
    const next = JSON.stringify([block?.id, bound, values, block?.questions, block?.submit]);
    if (source === next) return;
    const asked = formQuestions(block).map(({ index }) => ({ index, values: ['label', 'placeholder'].map((part) =>
      /** @type {FormBox} */ (values.find(({ name }) => name === `form-${part}-${index}`))) }));
    const own = values.filter(({ name }) => !/-\d+$/.test(name));
    const [frame, list] = [JSON.stringify([block?.id, bound]), JSON.stringify(block?.questions) ?? ''];
    // Its own edit came back, or other words of the form changed: the questions keep their boxes, and focus.
    if (frame === shape && (list === stored || list === pending)) {
      boxes.forEach((box, i) => take(box, own[i]));
      let at = 0;
      if (list !== stored) for (const row of rows) {
        if (blank(row)) continue;
        const { index, values: [label, example] } = asked[at++];
        row.index = index;
        take(row.label, label);
        take(row.example, example);
      }
    } else {
      boxes = own.map(makeBox);
      rows = asked.map(({ index, values }) => makeRow(index, values));
      region.replaceChildren(...rows.map(({ part }) => part));
      const [title, intro, send] = boxes.map(({ control }) => control.field);
      stack.replaceChildren(...send ? [title, intro, region, note, add.host, send] : []);
    }
    [source, shape, stored] = [next, frame, list];
  }

  /** The words of a box, when they have changed and may be stored. @param {ReturnType<typeof makeBox>} box
   * @param {string} name */
  function edited(box, name) {
    const value = words(box), changed = !locked && !box.locked && value !== box.value;
    const invalid = changed && Boolean(box.required) && !value;
    return { value, changed: changed && !invalid,
      issues: box.control.issue(invalid ? `${name} cannot be empty.` : '') };
  }

  function read() {
    /** @type {Record<string, string>} */ const said = {};
    /** @type {string[]} */ const left = [];
    /** @type {(number | object)[]} */ const order = [];
    let issues = 0, count = 0;
    const list = Array.isArray(current?.questions) ? current.questions : [];
    const taken = [...list.map((each) => each?.id), ...rows.map(({ id }) => id)];
    for (const box of boxes) {
      const { value, changed, issues: found } = edited(box, box.label);
      issues += found;
      if (changed) said[box.name] = value;
      box.control.lock(locked, box.locked ? bound : '', titles);
    }
    const filled = rows.filter((row) => !blank(row)).length;
    rows.forEach((row, i) => {
      const { index, label, example, up, down, remove } = row, empty = blank(row);
      const name = empty ? `Blank question ${left.length + 1}` : `Question ${++count}`;
      label.control.nameField(name);
      example.control.nameField(`${name} example`);
      for (const { host, slot } of [up, down, remove]) {
        for (const part of [host, slot]) part.setAttribute('aria-label', `${slot.textContent} ${name.toLowerCase()}`);
      }
      for (const { control } of [label, example]) control.lock(locked);
      const last = !empty && filled === 1;
      up.setDisabled(locked || i === 0);
      down.setDisabled(locked || i === rows.length - 1);
      remove.setDisabled(locked || last);
      remove.slot.title = last ? LAST : '';
      if (empty) left.push(name);
      const ask = edited(label, name), eg = edited(example, name);
      issues += ask.issues;
      if (index !== undefined) {
        order.push(index);
        if (ask.changed) said[label.name] = ask.value;
        if (eg.changed) said[example.name] = eg.value;
      } else if (!empty) {
        // An example alone is no question.
        if (!ask.value) issues += label.control.issue(`${name} cannot be empty.`);
        row.id ||= questionId(current?.id ?? '', taken);
        taken.push(row.id);
        order.push(textQuestion(row.id, ask.value, eg.value));
      }
    });
    add.setDisabled(locked);
    note.textContent = !left.length ? '' : left.length === 1 ? `${left[0]} is empty, so it isn’t in the form.`
      : `${left.length} blank questions are empty, so they aren’t in the form.`;
    note.hidden = !left.length;
    if (!current || locked) return { set: {}, issues: 0 };
    const set = formPatch(current, said);
    if (JSON.stringify(order) !== JSON.stringify(formQuestions(current).map(({ index }) => index))) {
      set.questions = arrangeQuestions(/** @type {unknown[]} */ (set.questions ?? list), order);
    }
    pending = JSON.stringify(set.questions ?? current.questions) ?? '';
    return { set, issues };
  }

  return { node, sync, read };
}
