import { readFileSync } from 'node:fs';
import { isDeepStrictEqual as same } from 'node:util';

const IDS = ['LAT-1', 'UNDO-1', 'KEY-1', 'SEAM-1'];
const RANKS = { p95: 95, p99: 99 };
const DIMENSIONS = ['x', 'y', 'w', 'h'];
const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const list = (value) => Array.isArray(value) && value.length > 0;
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const name = (value) => typeof value === 'string' && value.trim().length > 0;
const count = (value) => Number.isSafeInteger(value) && value >= 0;

export function loadFeelLaws(file = new URL('../../feel/laws.json', import.meta.url)) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

const finding = (event_index, metric, measured, threshold, details = {}) =>
  ({ event_index, metric, measured, threshold, ...details });
const missing = (index, metric, details = {}) => finding(index, metric, null, null, details);
const verdict = (id, status, measured, threshold, failures) => ({ id, status, measured, threshold, failures });

function required(events, type, failures) {
  const matches = events.filter(({ event }) => event?.type === type);
  if (!matches.length) failures.push(missing(null, type));
  return matches;
}

const drags = (events) =>
  events.filter(({ event }) => event?.type === 'gesture' && event.input === 'pointer');

function latency(events, law, cpu) {
  const failures = [], measured = { p95: null, p99: null };
  if (cpu !== law.cpu_throttle) {
    failures.push(finding(null, 'cpu_throttle', cpu ?? null, law.cpu_throttle));
  }
  const pointers = drags(events);
  if (!pointers.length) failures.push(missing(null, 'pointer-gesture'));
  const samples = new Map(pointers.map(({ index }) => [index, []]));
  for (const { event, index } of events) {
    if (event?.type !== 'pointer-move') continue;
    const { input_frame: input, present_frame: present, gesture_index } = event;
    if (!samples.has(gesture_index) || gesture_index <= index) {
      failures.push(missing(index, 'pointer-gesture-reference', { gesture_index }));
    } else if (!count(input) || !count(present) || present <= input) {
      const earliest = count(input) ? input + 1 : null;
      failures.push(finding(index, 'present_frame', present ?? null, earliest));
    } else {
      samples.get(gesture_index).push({ index, missed: present - input - 1 });
    }
  }
  for (const [gesture_index, moves] of samples) {
    if (!moves.length) {
      failures.push(missing(gesture_index, 'pointer-move'));
      continue;
    }
    moves.sort((a, b) => a.missed - b.missed);
    for (const [metric, percentile] of Object.entries(RANKS)) {
      const value = moves[Math.ceil(percentile * moves.length / 100) - 1].missed;
      const threshold = law.threshold[metric];
      measured[metric] = Math.max(measured[metric] ?? 0, value);
      if (value <= threshold) continue;
      for (const { index, missed } of moves) {
        if (missed > threshold) failures.push(finding(index, metric, missed, threshold, { gesture_index }));
      }
    }
  }
  return verdict(law.id, failures.length ? 'fail' : 'pass', measured, law.threshold, failures);
}

function exact(failures, index, metric, value, expected) {
  if (!same(value, expected)) failures.push(finding(index, metric, value ?? null, expected));
}

function history(events, failures) {
  for (const { event, index } of required(events, 'gesture', failures)) {
    const { input, before, after, undo, redo, undo_steps, op_batches } = event;
    if (!['pointer', 'keyboard', 'batch'].includes(input) || ![before, after, undo, redo].every(object)) {
      failures.push(missing(index, 'gesture-states'));
      continue;
    }
    if (same(before, after)) failures.push(missing(index, 'committed-change'));
    exact(failures, index, 'undo_steps', undo_steps, 1);
    exact(failures, index, 'op_batches', op_batches, 1);
    exact(failures, index, 'undo', undo, before);
    exact(failures, index, 'redo', redo, after);
  }
}

function focus(event, index, failures, retain) {
  if (!Array.isArray(event.focus) || event.focus.length < 2 || !event.focus.every(name)) {
    failures.push(missing(index, 'focus-samples'));
    return;
  }
  const evictions = event.focus.filter((id) => id.toLowerCase() === 'body').length;
  if (evictions) failures.push(finding(index, 'focus-evictions', evictions, 0));
  const [start] = event.focus;
  if (retain) {
    const changed = event.focus.find((target) => target !== start);
    exact(failures, index, 'focus-retention', changed ?? start, start);
  }
}

function keyboard(events, failures, proof) {
  const gestures = required(events, 'gesture', failures);
  const keys = [];
  for (const { event, index } of gestures) {
    if (event.input !== 'keyboard') continue;
    focus(event, index, failures, true);
    if (!object(event.before) || !object(event.after) || !list(event.keys)
      || !event.keys.every((key) => name(key?.key) && typeof key.shift_key === 'boolean')) {
      failures.push(missing(index, 'keyboard-gesture'));
      continue;
    }
    keys.push(event);
  }
  const nudges = (event, shift) => event.keys.some((key) => ARROWS.includes(key.key) && key.shift_key === shift);
  const pointers = drags(gestures);
  const modes = new Map([['move', false], ['resize', true]]);
  for (const action of modes.keys()) {
    if (!pointers.some(({ event }) => event.action === action)) failures.push(missing(null, `pointer-${action}`));
  }
  for (const { event, index } of pointers) {
    if (!name(event.action) || !object(event.before) || !object(event.after)) {
      failures.push(missing(index, 'pointer-states'));
      continue;
    }
    const twin = keys.some((key) => key.action === event.action && same(key.before, event.before)
      && same(key.after, event.after) && (!modes.has(event.action) || nudges(key, modes.get(event.action))));
    if (!twin) failures.push(finding(index, 'missing-keyboard-twin', 1, 0));
  }
  const order = proof.reading_order;
  for (const { event, index } of required(events, 'tab', failures)) {
    focus(event, index, failures, false);
    if (!list(order) || !order.every(name) || new Set(order).size !== order.length
      || !list(event.focus) || typeof event.shift_key !== 'boolean') {
      failures.push(missing(index, 'tab-route'));
      continue;
    }
    const from = event.focus[0];
    const target = order[order.indexOf(from) + (event.shift_key ? -1 : 1)];
    if (!target || (from !== 'canvas' && !order.includes(from))) {
      failures.push(missing(index, 'tab-target'));
      continue;
    }
    exact(failures, index, 'tab-focus', event.focus.at(-1), target);
    exact(failures, index, 'tab-selection', event.selected, target);
  }
  for (const { event, index } of required(events, 'escape', failures)) {
    focus(event, index, failures, true);
    if (![event.before, event.preview, event.after].every(object) || same(event.before, event.preview)) {
      failures.push(missing(index, 'escape-states'));
      continue;
    }
    exact(failures, index, 'cancel-state', event.after, event.before);
    exact(failures, index, 'cancel-undo-steps', event.undo_steps, 0);
    exact(failures, index, 'cancel-op-batches', event.op_batches, 0);
  }
}

function boxesById(boxes) {
  if (!list(boxes)) return null;
  const result = new Map();
  for (const box of boxes) {
    const id = box?.block ?? box?.id;
    if (!name(id) || result.has(id) || !DIMENSIONS.every((key) => Number.isFinite(box[key]))
      || box.w < 0 || box.h < 0) return null;
    result.set(id, box);
  }
  return result;
}

function boxDiff(failures, index, reference, sample, phase) {
  const before = boxesById(reference), after = boxesById(sample);
  if (!before || !after) {
    failures.push(missing(index, 'box-samples', { phase }));
    return;
  }
  for (const block of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(block), b = after.get(block);
    if (!a || !b) {
      failures.push(finding(index, 'box-membership', 1, 0, { phase, block }));
      continue;
    }
    const delta = Math.max(...DIMENSIONS.map((key) => Math.abs(a[key] - b[key])));
    if (delta) failures.push(finding(index, 'box-drift-px', delta, 0, { phase, block }));
  }
}

function switchFrame(failures, index, visits, frames) {
  if (!list(visits) || visits.length < 3 || !visits.every((v) =>
    name(v?.frame) && count(v.width) && v.width > 0 && object(v.state) && count(v.undo_depth))) {
    failures.push(missing(index, 'frame-visits'));
    return;
  }
  const [first] = visits, last = visits.at(-1);
  const viewport = ({ frame, width }) => [frame, width];
  exact(failures, index, 'return-frame', viewport(last), viewport(first));
  if (!visits.some((v) => v.frame !== first.frame)) failures.push(missing(index, 'different-frame'));
  for (const [phase, { frame, width, state, undo_depth, boxes }] of visits.entries()) {
    boxDiff(failures, index, frames?.[frame]?.[width], boxes, phase);
    exact(failures, index, 'frame-switch-state', state, first.state);
    exact(failures, index, 'frame-switch-undo-depth', undo_depth, first.undo_depth);
  }
}

function seams(events, failures, proof) {
  for (const { event, index } of required(events, 'text-edit', failures)) {
    for (const phase of ['editing', 'after']) boxDiff(failures, index, event.before, event[phase], phase);
  }
  for (const { event, index } of required(events, 'frame-switch', failures)) {
    switchFrame(failures, index, event.visits, proof.boxes);
  }
  for (const { event, index } of required(events, 'op-loss', failures)) {
    if (event.op?.op !== 'turn-into' || !Array.isArray(event.lost) || !event.lost.every(name)
      || new Set(event.lost).size !== event.lost.length) {
      failures.push(missing(index, 'measured-op-loss'));
      continue;
    }
    exact(failures, index, 'declared-op-drops', event.op.drops, event.lost.toSorted());
  }
}

const CHECKS = { 'UNDO-1': history, 'KEY-1': keyboard, 'SEAM-1': seams };

function tally(events, proof, law) {
  const failures = [];
  CHECKS[law.id](events, failures, proof);
  const units = failures.filter((f) => f.measured !== null).map((f) => `${f.event_index}:${f.block ?? ''}`);
  const measured = new Set(units).size;
  const failed = measured > law.threshold || failures.some((f) => f.measured === null);
  return verdict(law.id, failed ? 'fail' : 'pass', measured, law.threshold, failures);
}

function valid(id, law) {
  return id === 'LAT-1'
    ? count(law?.cpu_throttle) && law.cpu_throttle > 0
      && Object.keys(RANKS).every((key) => count(law.threshold?.[key]))
    : count(law?.threshold);
}

// Input is { proof, trace }. Trace fields are doc_id, starting rev, cpu_throttle and events.
// A pointer-move links input_frame and present_frame to a gesture by its zero-based gesture_index.
// A gesture captures input, action, before/after/undo/redo, undo_steps and op_batches.
// Keyboard gestures capture keys ({key, shift_key}) and ordered focus samples. Tab adds selected and shift_key.
// Escape captures before/preview/after plus focus, undo_steps and op_batches.
// Text edits capture before/editing/after boxes. Frame visits capture frame, width, boxes, state and undo_depth.
// An op-loss sample pairs an applied turn-into op with the observed lost field paths.
export function verifyFeelLaws(bundle, laws) {
  const { proof, trace } = bundle ?? {};
  const paired = name(proof?.doc_id) && (name(proof.rev) || Number.isSafeInteger(proof.rev))
    && proof.doc_id === trace?.doc_id && proof.rev === trace?.rev;
  const events = list(trace?.events) ? Array.from(trace.events, (event, index) => ({ event, index })) : [];
  return IDS.map((id) => {
    const matches = Array.isArray(laws) ? laws.filter((law) => law?.id === id) : [];
    const [law] = matches;
    if (matches.length !== 1 || !valid(id, law)) {
      return verdict(id, 'fail', null, null, [missing(null, 'law-definition')]);
    }
    if (!paired || !events.length) {
      const metric = paired ? 'trace-events' : 'proof-trace-revision';
      return verdict(id, 'fail', null, law.threshold, [missing(null, metric)]);
    }
    return id === 'LAT-1' ? latency(events, law, trace.cpu_throttle) : tally(events, proof, law);
  });
}
