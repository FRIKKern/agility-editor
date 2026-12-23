import { articleFlow } from '../canvas/article-flow.js';
import { effectiveFrame, resolvePlaces } from '../canvas/grid.js';
import { frameAt, isPinned } from '../model/place.js';
import { createChromeButton } from './button.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('../ops/place.js').PlaceOp | import('../ops/place.js').PinFrameOp} LayoutOp */

const FIELDS = [
  ['row', 'Row'], ['col', 'Column'], ['rowSpan', 'Row span'], ['colSpan', 'Column span'], ['z', 'Layer'],
  ['focalX', 'Focal X (%)'], ['focalY', 'Focal Y (%)'],
];

/** @param {Document} doc @param {string} name @param {string} title */
function numberField(doc, name, title) {
  const field = doc.createElement('ui-field');
  field.dataset.slot = 'field';
  const label = doc.createElement('ui-field-label');
  label.dataset.slot = 'field-label';
  label.textContent = title;
  const host = doc.createElement('ui-input');
  host.setAttribute('aria-label', title);
  const input = /** @type {HTMLInputElement} */ (doc.createElementNS('http://www.w3.org/1999/xhtml', 'input'));
  input.dataset.slot = 'input';
  input.name = name;
  input.type = 'number';
  input.required = true;
  input.setAttribute('aria-label', title);
  if (name.startsWith('focal')) {
    input.min = '0';
    input.max = '100';
    input.step = 'any';
  } else if (name !== 'z') {
    input.min = '1';
  }
  const error = doc.createElement('ui-field-error');
  error.dataset.slot = 'field-error';
  error.textContent = 'Enter a valid number.';
  error.hidden = true;
  host.append(input);
  field.append(label, host, error);
  return { field, input, error, label: title };
}

/** @param {Section} section @param {Record<string, Place>} places @param {string} id @param {number} cols */
function stackedArea(section, places, id, cols) {
  // Match the canvas fallback for a child without a place in a pinned frame.
  let row = Object.values(places).reduce((end, place) => Math.max(end, place.area[2]), 1);
  for (const child of section.blocks) {
    if (child.id === id) break;
    if (!Object.hasOwn(places, child.id)) row++;
  }
  return [row, 1, row + 1, cols + 1];
}

/** @param {number[]} values @param {number} cols */
function fieldIssues(values, cols) {
  const [row, col, rowSpan, colSpan, z, x, y] = values;
  const whole = (/** @type {number} */ n) => Number.isInteger(n) && n >= 1;
  const percent = (/** @type {number} */ n) => Number.isFinite(n) && n >= 0 && n <= 100;
  const rowEnd = row + rowSpan, colEnd = col + colSpan;
  const validCol = whole(col) && col <= cols, validColSpan = whole(colSpan) && colSpan <= cols;
  const invalidRowEnd = whole(row) && (!Number.isInteger(rowEnd) || rowEnd <= row);
  const invalidWidth = validCol && validColSpan && (colEnd > cols + 1 || colEnd <= col);
  const widthIssue = invalidWidth ? `Column and span must fit within ${cols} columns.` : '';
  return [
    whole(row) ? '' : 'Enter a whole row number of 1 or more.',
    validCol ? widthIssue : `Enter a whole column number from 1 to ${cols}.`,
    !whole(rowSpan) ? 'Enter a whole row span of 1 or more.'
      : invalidRowEnd ? 'Use a smaller row or row span.' : '',
    validColSpan ? widthIssue : `Enter a whole column span from 1 to ${cols}.`,
    Number.isInteger(z) ? '' : 'Enter a whole layer number.',
    percent(x) ? '' : 'Enter a percentage from 0 to 100.',
    percent(y) ? '' : 'Enter a percentage from 0 to 100.',
  ];
}

/** @param {number} value */
const toPercent = (value) => Number((value * 100).toPrecision(15));

/**
 * Builds a controlled inspector. Pass the updated section to sync after applying a request.
 * With `area` it has Row, Column and their spans, then Pin frame or Reset, names the screen size they change and hides
 * with no block.
 * @param {Document} doc
 * @param {{ onOp: (op: LayoutOp) => void, area?: boolean }} options
 */
export function createPlaceInspector(doc, { onOp, area = false }) {
  const panel = doc.createElement('section');
  panel.dataset.slot = 'agility-place-inspector';
  panel.setAttribute('aria-label', 'Placement');
  const status = doc.createElement('p');
  status.dataset.slot = 'agility-place-status';
  status.setAttribute('aria-live', 'polite');
  const empty = doc.createElement('p');
  empty.textContent = 'Select a single block to edit its layout.';
  const fields = FIELDS.map(([name, title]) => numberField(doc, name, title));

  /** @type {ReturnType<typeof readState>} */ let state = null;

  function readDraft() {
    const baseline = state?.baseline ?? [];
    const values = fields.slice(0, baseline.length).map(({ input }) => input.valueAsNumber);
    const issues = fieldIssues(values, state?.active.cols ?? 0);
    fields.forEach(({ field, input, error }, index) => {
      const issue = index < values.length && !state?.readOnly ? issues[index] : '';
      if (issue && error.textContent !== issue) error.textContent = issue;
      error.hidden = !issue;
      field.toggleAttribute('invalid', Boolean(issue));
      input.toggleAttribute('data-invalid', Boolean(issue));
      // Said where the form is closed over it (panel-line-said.js).
      field.toggleAttribute('data-changed', index < values.length && values[index] !== baseline[index]);
    });
    const changed = values.some((value, index) => value !== baseline[index]);
    if (!state?.readOnly && changed && !issues.slice(0, values.length).some(Boolean)) return values;
    return null;
  }

  const pin = createChromeButton(doc, 'Pin frame', () => {
    if (!state || state.readOnly || state.pinned) return;
    const { section, frame, active, places } = state;
    onOp({ op: 'pin-frame', section: section.id, frame,
      pin: structuredClone(active.pin ?? { by: 'owner', reason: 'Pin frame' }), places: structuredClone(places) });
  });
  const reset = createChromeButton(doc, 'Reset to derived layout', () => {
    if (!state || state.readOnly || !state.pinned || state.active.ref) return;
    onOp({ op: 'pin-frame', section: state.section.id, frame: state.frame, pin: null });
  });
  /** The step that puts the typed numbers in the page. null: there are none, or they can't be used.
   * @returns {import('../ops/place.js').PlaceOp | null} */
  const plan = () => {
    const values = readDraft();
    apply.setDisabled(!values);
    if (!values || !state?.block) return null;
    const { section, frame, pinned, block, places, place, baseline } = state;
    const [row, col, rowSpan, colSpan, z, x, y] = values;
    /** @type {Place['area']} */ const area = [row, col, row + rowSpan, col + colSpan];
    const layer = z === baseline[4] ? {} : { z };
    /** @type {Place['focal']} */
    const focal = values.length > 5 && (x !== baseline[5] || y !== baseline[6]) ? [
      x === baseline[5] ? place?.focal?.[0] ?? 0.5 : x / 100,
      y === baseline[6] ? place?.focal?.[1] ?? 0.5 : y / 100,
    ] : undefined;
    return { op: 'place', section: section.id, frame, id: block.id, area, ...layer,
      ...(focal && { focal }), ...(!pinned && { derived: structuredClone(places) }) };
  };
  const submit = () => {
    const op = plan();
    if (op) onOp(op);
  };
  const apply = createChromeButton(doc, 'Apply layout', submit);

  apply.host.setAttribute('focusable-when-disabled', '');
  pin.host.dataset.slot = 'agility-place-pin';
  reset.host.dataset.slot = 'agility-place-reset';
  // In Layout, Row stays one Tab from its button: the frame's own buttons come after Apply layout.
  const frameButtons = [pin.host, reset.host];
  panel.append(status, ...(area ? [] : frameButtons), empty, ...fields.map(({ field }) => field), apply.host,
    ...(area ? frameButtons : []));
  for (const { input } of fields) {
    input.addEventListener('input', () => apply.setDisabled(!readDraft()));
    // Enter applies, as in the block's own fields.
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) apply.slot.click();
    });
  }

  /** @param {{ section: Section | null, frame: string, block: Block | null, readOnly?: boolean }} view */
  function readState({ section, frame, block, readOnly = false }) {
    frame = effectiveFrame(section, frame);
    const active = frameAt(section, frame);
    if (!active) return null;
    const pinned = isPinned(active);
    const places = resolvePlaces(section, frame);
    block = section.blocks.find(({ id }) => id === block?.id) ?? null;
    const place = block && Object.hasOwn(places, block.id) ? places[block.id] : undefined;
    const baseline = [];
    if (block) {
      const [r0, c0, r1, c1] = place?.area ?? stackedArea(section, places, block.id, active.cols);
      baseline.push(r0, c0, r1 - r0, c1 - c0, place?.z ?? 0);
      if (block.type === 'figure' || block.type === 'image') {
        baseline.push(...(place?.focal ?? [0.5, 0.5]).map(toPercent));
      }
    }
    return { section, frame, active, pinned, places, block, place, baseline, readOnly };
  }

  /** @param {Parameters<typeof readState>[0]} view */
  function sync(view) {
    const next = readState(view);
    const changed = next?.section.id !== state?.section.id || next?.frame !== state?.frame
      || next?.block?.id !== state?.block?.id || next?.block?.type !== state?.block?.type
      || next?.active.cols !== state?.active.cols || next?.pinned !== state?.pinned
      || next?.baseline.some((value, index) => value !== state?.baseline[index]);
    state = next;
    panel.hidden = !(area ? next?.block : next);
    // The frame's name as the Width readout says it: the editor's Screen size switch is hidden beside it.
    const size = next && `Changes the ${next.frame[0].toUpperCase()}${next.frame.slice(1)} layout`;
    const flow = next?.block && articleFlow(next.section, next.frame, next.block.id);
    const layout = flow ? 'Moves the block in the article.' : size;
    const message = !next ? '' : area ? layout : next.pinned ? 'Pinned frame' : 'Derived frame';
    if (status.textContent !== message) status.textContent = message;
    pin.host.hidden = !next || next.pinned;
    reset.host.hidden = !next?.pinned || next.active.ref === true;
    pin.setDisabled(pin.host.hidden || next.readOnly);
    reset.setDisabled(reset.host.hidden || next.readOnly);
    empty.hidden = Boolean(next?.block);
    fields.forEach(({ field, input }, index) => {
      const value = next?.baseline[index];
      field.hidden = value === undefined || (area && index > 3);
      input.readOnly = field.hidden || next.readOnly;
      if (index === 1 || index === 3) input.max = next ? String(next.active.cols) : '';
      if (changed) input.value = value === undefined ? '' : String(value);
    });
    apply.setDisabled(!readDraft());
  }

  /** Puts the block's own place back in every field, as Escape does to the block's own words. */
  function discard() {
    fields.forEach(({ input }, index) => {
      const value = state?.baseline[index];
      input.value = value === undefined ? '' : String(value);
    });
    apply.setDisabled(!readDraft());
  }

  /** The numbers that are typed and not applied, and why they can't be. `stand`: whether they are still there.
   * null: there are none. */
  function pending() {
    const typed = fields.filter(({ input }, i) => input.valueAsNumber !== state?.baseline[i] && i < (
      state?.baseline.length ?? 0)).map(({ input, label }) => ({ input, label, value: input.value }));
    if (!state?.block || !typed.length) return null;
    return { block: state.block, why: fields.find(({ error }) => !error.hidden)?.error.textContent ?? '',
      names: typed.map(({ label }) => label).join(' and '),
      numbers: typed.map(({ label, value }) => `${label} ${value || 'empty'}`).join(', '),
      stand: () => typed.every(({ input, value }) => input.value === value) };
  }

  sync({ section: null, frame: '', block: null });
  return { panel, sync, discard, plan, submit, pending };
}
