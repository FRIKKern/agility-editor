import { articleFlow } from '../canvas/article-flow.js';
import { effectiveFrame, resolvePlaces } from '../canvas/grid.js';
import { frameAt, isPinned } from '../model/place.js';
import { createChromeButton } from './button.js';
import { fieldIssues, stackedArea } from './place-numbers.js';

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
  /** What stood in each field when the author began to type in it. @type {(number | undefined)[]} */ let began = [];
  /** @param {number} index */
  const isTyped = (index) => index < (state?.baseline.length ?? 0)
    && fields[index].input.valueAsNumber !== state?.baseline[index];

  function readDraft() {
    const baseline = state?.baseline ?? [];
    const values = fields.slice(0, baseline.length).map(({ input }) => input.valueAsNumber);
    const changed = values.map((value, index) => value !== baseline[index]);
    // Only Layout closes empty rows, visiting each covered row. Saved rows past the limit don't hold the columns back.
    const rows = area && (changed[0] || changed[2]) ? 10_000 : undefined;
    const issues = fieldIssues(values, state?.active.cols ?? 0, rows);
    fields.forEach(({ field, input, error }, index) => {
      const issue = index < values.length && !state?.readOnly ? issues[index] : '';
      if (issue && error.textContent !== issue) error.textContent = issue;
      error.hidden = !issue;
      field.toggleAttribute('invalid', Boolean(issue));
      input.toggleAttribute('data-invalid', Boolean(issue));
      // Said where the form is closed over it (panel-line-said.js).
      field.toggleAttribute('data-changed', Boolean(changed[index]));
    });
    if (!state?.readOnly && changed.some(Boolean) && !issues.slice(0, values.length).some(Boolean)) return values;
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
      if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) apply.slot.click();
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

  /** @param {Parameters<typeof readState>[0]} view @param {boolean} [keep] whether numbers typed for the same block and
   * frame stay, when the block's place is another. The other fields show the new one. */
  function sync(view, keep = false) {
    const next = readState(view);
    const same = keep && next?.section.id === state?.section.id && next?.frame === state?.frame
      && next?.block?.id === state?.block?.id;
    const typed = fields.map((_, index) => same && isTyped(index));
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
      if (typed[index] && value !== undefined) return;
      began[index] = value;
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
    began = [...state?.baseline ?? []];
    apply.setDisabled(!readDraft());
  }

  /** Which of the typed numbers somebody else changed while they stood there, by their place in FIELDS. */
  const over = () => fields.flatMap((_, index) =>
    isTyped(index) && began[index] !== state?.baseline[index] ? [index] : []);

  /** The numbers that are typed and not applied, in which view, and why they can't be. null: there are none. */
  function pending() {
    const typed = fields.filter((_, index) => isTyped(index))
      .map(({ input, label }) => ({ label, value: input.value }));
    if (!state?.block || !typed.length) return null;
    return { block: state.block, frame: state.frame,
      why: fields.find(({ error }) => !error.hidden)?.error.textContent ?? '',
      names: typed.map(({ label }) => label).join(' and '),
      numbers: typed.map(({ label, value }) => `${label} ${value || 'empty'}`).join(', ') };
  }

  /** Read the digits themselves, even before the input event marks the field. */
  const written = () => fields.flatMap(({ input }, i) =>
    i < (state?.baseline.length ?? 0) && input.value !== String(state.baseline[i])
      ? [[state.block.id, state.frame, input.name, input.value]] : []);

  sync({ section: null, frame: '', block: null });
  return { panel, sync, discard, plan, submit, pending, over, written };
}
