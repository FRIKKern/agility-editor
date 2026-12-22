import { arrangeQuestions, formBoxes, formPatch, questionId } from '../core/block-content.js';
import { boundField } from '../model/bound-display.js';
import { cleanWords } from '../model/block-words.js';
import { formQuestions } from '../model/form-words.js';
import { createChromeButton } from './button.js';
import { inspectorField, inspectorGroup } from './inspector-field.js';
import { holdPress } from './inspector-hold.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('./inspector-field.js').InspectorOptions} InspectorOptions */
/** @typedef {ReturnType<typeof formBoxes>[number]} FormBox */

const GAP = 'var(--agility-gap-s, calc(var(--ui-spacing)*2))';
const LAST = 'A form keeps at least one question.';
const WAITS = 'Not done: the page couldn’t take it yet. Your words are still here.';
const BLANK = 'A blank question isn’t in the form.';
let nextReasonId = 0;
/** The boxes of a question that has no words yet. @type {FormBox[]} */
const NEW = [{ name: 'form-label-new', label: '', value: '', required: true },
  { name: 'form-placeholder-new', label: '', value: '' }];

/** A form's own words, and its questions as a list has its items (list-inspector.js): added, moved and removed. Each
 * of those is applied at once, so each is one Undo. The page takes it first: a row never goes before it has.
 * @param {Document} doc @param {InspectorOptions} options */
export function createFormInspector(doc, options) {
  const { refresh, submit = () => false } = options;
  const { node, stack } = inspectorGroup(doc, 'form');
  const region = doc.createElement('div');
  region.style.cssText = 'display:grid;gap:var(--agility-gap-m, calc(var(--ui-spacing)*4))';
  const add = createChromeButton(doc, 'Add question', () => { submit(); addAfter(rows.length - 1); });
  Object.assign(add.slot.dataset, { variant: 'outline', size: 'sm' });
  const [note, reason] = ['', LAST].map((text) => {
    const line = doc.createElement('p');
    line.textContent = text;
    line.style.cssText = 'margin:0;color:var(--ui-foreground)';
    return line;
  });
  note.setAttribute('aria-live', 'polite');
  reason.id = `agility-last-question-${++nextReasonId}`;
  /** @type {ReturnType<typeof makeBox>[]} */ let boxes = [];
  /** @type {ReturnType<typeof makeRow>[]} */ let rows = [];
  /** @type {Block | null} */ let current = null;
  /** @type {number[]} */ let indices = [];
  let source = '', shape = '', stored = '', pending = '', bound = '', waits = '', edited = '';
  let locked = true;
  /** @type {FieldTitles} */ let titles;

  holdPress(node, submit);
  node.addEventListener('input', () => { waits = ''; }, true);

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
    part.append(label.control.field, example.control.field, actions);
    const row = { index, label, example, part, up, down, remove, id: '', name: '' };
    // As in a list, Enter applies and opens the next question, and on a blank one it takes that away.
    part.addEventListener('keydown', (event) => {
      const at = /** @type {HTMLInputElement} */ (event.target);
      if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 || event.metaKey || event.ctrlKey
        || !at.matches('input') || at.readOnly) return;
      event.preventDefault();
      event.stopPropagation();
      if (blank(row)) move(row, 0);
      else if (taken()) addAfter(rows.indexOf(row));
    }, true);
    return row;
  }
  const words = (/** @type {ReturnType<typeof makeBox>} */ box) => cleanWords(box.control.input.value);
  const blank = (/** @type {ReturnType<typeof makeRow>} */ { index, label, example }) =>
    index === undefined && !words(label) && !words(example);

  /** An example alone is no question. */
  const asks = (/** @type {ReturnType<typeof makeRow>} */ { index, label }) => index !== undefined || !!words(label);
  const draw = () => region.replaceChildren(...rows.map(({ part }) => part));

  /** Applies what waits. Whether the page has it all; if not, that is said. */
  function taken() {
    submit();
    const { set, issues } = read();
    waits = issues || Object.keys(set).length ? WAITS : '';
    refresh();
    return !waits;
  }

  /** @param {number} at */
  function addAfter(at) {
    const row = makeRow();
    rows.splice(at + 1, 0, row);
    waits = '';
    draw();
    refresh();
    row.label.control.input.focus();
  }

  /** @param {ReturnType<typeof makeRow>} row @param {number} by 0 takes it out */
  function move(row, by) {
    const { input } = row.label.control;
    // Emptied and then taken out, it goes as it is in the page.
    if (!by && row.index !== undefined && !words(row.label)) input.value = row.label.value;
    // Words that wait are a step of their own first.
    if (!blank(row) && !taken()) return;
    const before = rows, from = rows.indexOf(row);
    if (from < 0) return;
    rows = rows.filter((each) => each !== row);
    if (by) rows.splice(from + by, 0, row);
    // Between blank ones there is nothing for the page to take.
    if (Object.keys(read().set).length && !submit()) {
      rows = before;
      waits = WAITS;
      return void refresh();
    }
    draw();
    refresh();
    if (by) {
      const [same, other] = by < 0 ? [row.up, row.down] : [row.down, row.up];
      (same.slot.hasAttribute('data-disabled') ? other.slot : same.slot).focus();
    } else (rows[Math.min(from, rows.length - 1)]?.label.control.input ?? add.slot).focus();
  }

  function lock() {
    for (const { control, locked: own } of boxes) control.lock(locked, own ? bound : '', titles);
    for (const { label, example } of rows) for (const { control } of [label, example]) control.lock(locked);
  }

  /** @param {Block | null} block @param {boolean} readOnly @param {FieldTitles} fields */
  function sync(block, readOnly, fields) {
    [current, locked, titles, bound] = [block, readOnly, fields, boundField(block)];
    const values = block ? formBoxes(block, fields) : [];
    const next = JSON.stringify([block?.id, bound, values, block?.questions, block?.submit]);
    if (source === next) return lock();
    waits = '';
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
      draw();
      const [title, intro, send] = boxes.map(({ control }) => control.field);
      stack.replaceChildren(...send ? [title, intro, region, note, add.host, send] : []);
    }
    [source, shape, stored, indices] = [next, frame, list, asked.map(({ index }) => index)];
    lock();
  }

  /** The words of a box, when they have changed and may be stored. @param {ReturnType<typeof makeBox>} box
   * @param {string} name */
  function change(box, name) {
    const value = words(box), changed = !locked && !box.locked && value !== box.value;
    const invalid = changed && Boolean(box.required) && !value;
    if (changed && !edited) edited = name;
    return { value, changed: changed && !invalid,
      issues: box.control.issue(invalid ? `${name} cannot be empty.` : '') };
  }

  /** @param {ReturnType<typeof makeRow>} row @param {string} name */
  function call(row, name) {
    if (row.name === name) return;
    row.name = name;
    row.label.control.nameField(name);
    row.example.control.nameField(`${name} example`);
    for (const { host, slot } of [row.up, row.down, row.remove]) {
      for (const part of [host, slot]) part.setAttribute('aria-label', `${slot.textContent} ${name.toLowerCase()}`);
    }
  }

  function read() {
    /** @type {Record<string, string>} */ const said = {};
    /** @type {(number | object)[]} */ const order = [];
    let issues = 0, count = 0, blanks = 0;
    edited = '';
    for (const box of boxes) {
      const { value, changed, issues: found } = change(box, box.label);
      issues += found;
      if (changed) said[box.name] = value;
    }
    const [only, more] = rows.filter(asks);
    if (locked || more || !only) reason.remove();
    rows.forEach((row, i) => {
      const { index, label, example, up, down, remove } = row, empty = blank(row);
      const last = !locked && !more && row === only;
      const name = empty ? `Blank question ${++blanks}` : `Question ${++count}`;
      call(row, name);
      up.setDisabled(locked || i === 0);
      down.setDisabled(locked || i === rows.length - 1);
      // As Delete block: in reach while it is held, its reason beside it.
      remove.host.toggleAttribute('focusable-when-disabled', last);
      remove.setDisabled(locked || last);
      if (last && !row.part.contains(reason)) row.part.append(reason);
      if (last) remove.slot.setAttribute('aria-describedby', reason.id);
      else remove.slot.removeAttribute('aria-describedby');
      const ask = change(label, name), eg = change(example, `${name} example`);
      issues += ask.issues;
      if (index !== undefined) {
        order.push(index);
        if (ask.changed) said[label.name] = ask.value;
        if (eg.changed) said[example.name] = eg.value;
      } else if (!empty) {
        if (!ask.value) issues += label.control.issue(`${name} cannot be empty.`);
        row.id ||= questionId(current?.id ?? '');
        order.push({ id: row.id, type: 'text', prompt: ask.value, ...eg.value && { placeholder: eg.value } });
      }
    });
    add.setDisabled(locked);
    const says = [waits, blanks && BLANK].filter(Boolean).join(' ');
    if (note.textContent !== says) note.textContent = says;
    note.hidden = !says;
    if (!current || locked) return { set: {}, issues: 0 };
    const set = formPatch(current, said);
    if (order.length !== indices.length || order.some((each, i) => each !== indices[i])) {
      set.questions = arrangeQuestions(/** @type {unknown[]} */ (set.questions ?? current.questions ?? []), order);
    }
    pending = JSON.stringify(set.questions ?? current.questions) ?? '';
    return { set, issues };
  }

  return { node, sync, read, edited: () => edited };
}
