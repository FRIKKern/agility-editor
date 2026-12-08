import { readFileSync, readdirSync } from 'node:fs';
import { isDeepStrictEqual as same } from 'node:util';
import { startMove, updateMove, endMove } from '../src/core/gesture/move.js';
import { startResize, updateResize, endResize } from '../src/core/gesture/resize.js';
import { createKeyLift } from '../src/core/keys/lift.js';
import { snapshot } from '../src/geometry/snapshot.js';
import { createStack } from '../src/history/stack.js';
import { applyOp } from '../src/ops/place.js';

/** @typedef {Parameters<typeof applyOp>[0]} Section */
/** @typedef {Parameters<typeof startResize>[4]} Pointer */
/** @typedef {Parameters<ReturnType<typeof createKeyLift>['press']>[2]} Key */
/** @typedef {{ area: string, z: number, rows: number }} Landing */
/** @typedef {{ code: string, field?: string, expected?: unknown, actual?: unknown, message?: string }} Finding */
/**
 * @typedef {{ kind: 'move', points: Pointer[], z?: number, ghosts?: Pointer[] } |
 *   { kind: 'resize', points: Pointer[], dir: string } |
 *   { kind: 'keyboard', keys: Key[] } | { kind: 'place', area: number[] }} Action
 * @typedef {{ name: string, before: Section, id: string, frame?: string, grid?: Parameters<typeof snapshot>[0],
 *   action: Action, recorded?: Partial<Landing> | null }} Recording
 * @typedef {{ name: string, ok: boolean, failures: Finding[], input?: 'pointer' | 'keyboard',
 *   before?: Section, after?: Section, undo?: Section, redo?: Section, landing?: Landing }} Replay
 */

/** @template T @param {T} value */
function freeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  Object.values(value).forEach(freeze);
  return value;
}

/** @param {string} field @param {unknown} actual @param {unknown} expected @returns {Finding[]} */
const diff = (field, actual, expected) => same(actual, expected) ? [] : [{ code: 'drift', field, expected, actual }];
const placesOf = (/** @type {Section} */ section, frame = 'wide') => section.layout.frames[frame].places;

/** @param {Recording} entry @param {ReturnType<typeof createStack>} history */
function run({ before, id, frame = 'wide', grid, name, action }, history, failures) {
  if (action.kind === 'keyboard') {
    const lift = createKeyLift({ history, apply: applyOp });
    let section = before;
    for (const key of action.keys) {
      const next = lift.press(section, { frame, id }, key);
      if (!next.handled) throw new Error(`unhandled ${key.key}`);
      section = next.section;
    }
    if (lift.lifted()) throw new Error('unfinished lift');
    return section;
  }
  if (action.kind === 'place')
    return history.gesture(before, name, [{ op: 'place', frame, id, area: action.area }]).section;
  const m = snapshot(grid ?? { left: 0, cols: Array(before.layout.frames[frame].cols).fill(60), rows: [60] });
  const [press, ...moves] = action.points;
  if (!moves.length || !action.points.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)))
    throw new Error('invalid pointer samples');
  let op;
  if (action.kind === 'resize') {
    if (!/^(n|s|e|w|ne|nw|se|sw)$/.test(action.dir)) throw new Error('invalid resize handle');
    const start = startResize(before, frame, id, action.dir, press, m);
    op = endResize(moves.reduce(updateResize, start));
  } else {
    if (action.ghosts) failures.push(...diff('ghosts.length', action.ghosts.length, action.points.length));
    let state = startMove(before, frame, id, press, m);
    for (const [index, point] of action.points.entries()) {
      if (index > 0) state = updateMove(state, point);
      if (!action.ghosts) continue;
      const { x, y } = state.ghost;
      const expected = action.ghosts[index];
      if (!(Math.abs(x - expected?.x) <= 1 && Math.abs(y - expected?.y) <= 1))
        failures.push({ code: 'drift', field: `ghost[${index}]`, expected, actual: { x, y } });
    }
    op = endMove(state);
    if (op && action.z !== undefined) op = { ...op, z: action.z };
  }
  return history.gesture(before, name, op ? [op] : []).section;
}

/** @param {Recording} entry on a pinned frame */
export function replayGestureRecording(entry) {
  /** @type {Finding[]} */ const failures = [];
  /** @type {Replay} */ const result = { name: entry?.name ?? '', ok: false, failures };
  try {
    const { frame, id, recorded } = entry;
    const history = createStack({ apply: applyOp });
    result.before = structuredClone(entry.before);
    const after = result.after = run(structuredClone(entry), history, failures);
    failures.push(...diff('undo.steps', history.steps().length, 1));
    if (same(result.before, after)) failures.push({ code: 'no-edit' });
    result.undo = history.undo(structuredClone(after))?.section;
    failures.push(...diff('undo', result.undo, result.before));
    result.redo = result.undo && history.redo(structuredClone(result.undo))?.section;
    failures.push(...diff('redo', result.redo, after));

    const places = placesOf(after, frame);
    const { area, z = 0 } = places[id];
    const last = Object.values(places).reduce((row, p) => Math.max(row, p.area[2]), 1);
    const rows = last - 1 + after.blocks.filter((block) => !Object.hasOwn(places, block.id)).length;
    const landing = result.landing = { area: area.join(' / '), z, rows };
    if (recorded !== undefined)
      for (const [field, value] of Object.entries(landing)) failures.push(...diff(field, value, recorded?.[field]));
  } catch (error) {
    failures.push({ code: 'invalid-recording', message: error.message });
  }
  result.ok = failures.length === 0;
  return freeze(result);
}

/** @param {Section['layout']['frames'][string]['places']} places @returns {Section} */
function section(places, ids = Object.keys(places)) {
  return { id: 'trace', type: 'section', blocks: ids.map((id) => ({ id, type: 'text' })),
    layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
      frames: { wide: { cols: 6, ref: true, places } } } };
}

// Input recipes for outcome-only fixtures.
/** @returns {Action} */
const move = (x, y, z = undefined) => ({ kind: 'move', points: [{ x: 10, y: 10 }, { x: 10 + x, y: 10 + y }], z });
/** @type {Record<string, Record<string, Action>>} */
const ACTIONS = {
  'UNDO-1': {
    'drag-card': move(120, 0),
    'add-card': { kind: 'place', area: [2, 1, 3, 2] },
  },
  'KEY-1': {
    'drag-card': move(60, 0),
    'arrow-right': { kind: 'keyboard', keys: [{ key: 'ArrowRight' }] },
    'drag-edge': { kind: 'resize', dir: 'e', points: [{ x: 120, y: 30 }, { x: 180, y: 30 }] },
    'shift-arrow-right': { kind: 'keyboard', keys: [{ key: 'ArrowRight', shiftKey: true }] },
  },
};
const SNAPS = {
  'drag-card': { before: section({ a: { area: [1, 1, 3, 4], z: 2 } }), action: move(60, 0) },
  'drop-on-top': { before: section({ a: { area: [1, 1, 3, 3], z: 1 }, b: { area: [2, 1, 4, 3], z: 2 } }),
    action: move(0, 60, 3) },
};

/** @param {{ name: string, samples: Record<string, number>[] }} drag @returns {Recording} */
function grab({ name, samples }) {
  if (!Array.isArray(samples) || samples.length < 2 || samples.some((s) =>
    !['pointer_x', 'pointer_y', 'block_x', 'block_y'].every((field) => Number.isFinite(s?.[field]))))
    throw new Error('invalid grab samples');
  const { block_x: left, block_y: top } = samples[0];
  const points = samples.map((s) => ({ x: s.pointer_x, y: s.pointer_y - top }));
  const ghosts = samples.map((s) => ({ x: s.block_x, y: s.block_y - top }));
  return { name, before: section({ a: { area: [1, 1, 2, 2] } }), id: 'a',
    grid: { left, cols: Array(6).fill(60), rows: [60] }, action: { kind: 'move', points, ghosts } };
}

const LISTS = { 'UNDO-1': 'gestures', 'KEY-1': 'gestures', 'SNAP-1': 'replays', 'GRAB-1': 'drags' };

/** @param {Section} state */
function layout(state, key) {
  if (!state) return null;
  return Object.fromEntries(Object.entries(placesOf(state)).map(([id, { area: [row, col, , end] }]) =>
    [id, key ? { col, w: end - col } : { col, row }]));
}

/** @param {Record<string, { col: number, row?: number, w?: number }>} start @param {string} id */
function fromLayout(start, id, key) {
  const places = Object.fromEntries(Object.entries(start).map(([id, p]) => {
    const { col } = p, row = key ? 1 : p.row, width = key ? p.w : 1;
    if (![col, row, width].every((n) => Number.isSafeInteger(n) && n > 0) || col + width > 7)
      throw new Error('invalid starting placement');
    const area = /** @type {[number, number, number, number]} */ ([row, col, row + 1, col + width]);
    return [id, { area }];
  }));
  return section(places, [...new Set([...Object.keys(places), id])]);
}

/** @param {string} law @param {any} trace @returns {Replay} */
function corpusReplay(law, trace) {
  const { name } = trace ?? {};
  if (typeof name !== 'string' || !name) throw new Error('missing trace name');
  if (law === 'GRAB-1') return replayGestureRecording(grab(trace));
  const recipes = law === 'SNAP-1' ? SNAPS : ACTIONS[law];
  if (!Object.hasOwn(recipes, name)) throw new Error('unknown trace');
  if (law === 'SNAP-1')
    return replayGestureRecording({ ...SNAPS[name], name, id: 'a', recorded: trace.recorded ?? null });
  const key = law === 'KEY-1';
  const action = ACTIONS[law][name];
  const id = action.kind === 'place' ? 'b' : 'a';
  const before = fromLayout(trace.before, id, key);
  const replay = replayGestureRecording({ name, before, action, id });
  const input = action.kind === 'keyboard' ? 'keyboard' : 'pointer';
  const failures = [...replay.failures];
  if (key) failures.push(...diff('input', input, trace.input));
  for (const phase of key ? ['before', 'after'] : ['before', 'after', 'undo', 'redo'])
    failures.push(...diff(phase, layout(replay[phase], key), trace[phase]));
  return { ...replay, ...(key && { input }), ok: !failures.length, failures };
}

/** @param {string} [root] the feel directory */
export function replayTraceCorpus(root = import.meta.dirname) {
  /** @type {(Replay & { law: string, file: string, index: number })[]} */ const results = [];
  /** @type {(Finding & { law: string, file: string, index?: number, name?: string })[]} */ const failures = [];
  for (const [law, key] of Object.entries(LISTS)) {
    const dir = `corpus/${law}`;
    let files = [];
    try { files = readdirSync(`${root}/${dir}`).filter((f) => f.endsWith('.json')).sort(); } catch { /* absent */ }
    if (!files.length) failures.push({ code: 'empty-corpus', law, file: dir });
    for (const f of files) {
      const file = `${dir}/${f}`;
      let traces;
      try {
        traces = JSON.parse(readFileSync(`${root}/${file}`, 'utf8'))[key];
      } catch {
        failures.push({ code: 'invalid-corpus', law, file });
        continue;
      }
      if (!Array.isArray(traces) || !traces.length) {
        failures.push({ code: 'empty-corpus', law, file });
        continue;
      }
      for (const [index, trace] of traces.entries()) {
        try { results.push({ ...corpusReplay(law, trace), law, file, index }); }
        catch (error) {
          const name = typeof trace?.name === 'string' ? trace.name : '';
          const failure = { code: 'invalid-recording', message: error.message };
          results.push({ law, file, index, name, ok: false, failures: [failure] });
        }
      }
    }
  }
  const keys = results.filter((r) => r.law === 'KEY-1' && r.ok);
  for (const r of keys) {
    if (keys.some((k) => k.input !== r.input && same(k.before, r.before) && same(k.after, r.after))) continue;
    r.failures.push({ code: 'keyboard-twin' });
    r.ok = false;
  }
  for (const { failures: found, law, file, index, name } of results)
    failures.push(...found.map((f) => ({ ...f, law, file, index, name })));
  return freeze({ ok: failures.length === 0, count: results.length, results, failures });
}

if (process.argv[1] === import.meta.filename) {
  const summary = replayTraceCorpus(process.argv[2]);
  console.log(JSON.stringify(summary, null, 2));
  process.exitCode = summary.ok ? 0 : 1;
}
