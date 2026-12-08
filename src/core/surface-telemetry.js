import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';

const COUNT_KEYS = /** @type {const} */ (['a11yWarnings', 'clipping', 'missingBindings', 'overflow', 'parityDrift']);

/** @typedef {import('../model/surface-id.js').Tier1SurfaceId} Surface */
/** @typedef {import('../model/surface-id.js').SurfaceIdInput} SurfaceInput */
/** @typedef {(typeof COUNT_KEYS)[number]} CountKey */
/** @typedef {Record<CountKey, number>} Counts */
/** @typedef {Partial<Counts> & { renderMs?: number }} BudgetInput */
/** @typedef {Readonly<Counts & { renderMs: number | null }>} Budget */
/** @typedef {{ budgets?: Partial<Record<SurfaceInput, BudgetInput>> }} Options */
/** @typedef {number | readonly { code: string }[]} Events */
/** @typedef {{ surface: SurfaceInput, renderMs?: number } & Partial<Record<CountKey, Events>>} Sample */
/** @typedef {Readonly<{ kind: 'surface-telemetry' }>} TelemetrySession */
/** @typedef {{ samples: number, minMs: number | null, maxMs: number | null, overBudget: number }} Latency */
/** @typedef {{ samples: number, counts: Counts, latency: Latency }} Totals */
/** @typedef {{ budget: Budget, totals: Totals }} Bucket */
/** @typedef {{ surfaces: Map<Surface, Bucket>, rollup: Totals }} SessionState */
/** @typedef {Readonly<{ surface: Surface, code: string, actual: number | null, limit: number | null }>} Reason */

/** @type {WeakMap<TelemetrySession, SessionState>} */
const sessions = new WeakMap();

/** @param {unknown} value @param {string} path */
function requireRecord(value, path) {
  if (!isDataRecord(value) || Array.isArray(value)) throw new TypeError(`${path} must be a plain object`);
  return value;
}

/** @param {object} object @param {string | number} key @param {string} path @returns {unknown} */
function ownData(object, key, path) {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (!descriptor) return undefined;
  if (!Object.hasOwn(descriptor, 'value')) throw new TypeError(`${path}.${key} must be an own data property`);
  return descriptor.value;
}

/** @param {unknown} value @param {string} path */
function count(value, path) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${path} must be a nonnegative safe integer`);
  }
  return value === 0 ? 0 : value;
}

/** @param {unknown} value @param {string} path */
function duration(value, path) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${path} must be finite, nonnegative milliseconds`);
  }
  return value === 0 ? 0 : value;
}

/** @param {unknown} value @param {string} path */
function eventCount(value, path) {
  if (!Array.isArray(value)) return count(value, path);
  if (Object.getPrototypeOf(value) !== Array.prototype) throw new TypeError(`${path} must be a plain array`);
  const length = count(ownData(value, 'length', path), `${path}.length`);
  for (let index = 0; index < length; index++) {
    const at = `${path}[${index}]`;
    const finding = requireRecord(ownData(value, index, path), at);
    const code = ownData(finding, 'code', at);
    if (typeof code !== 'string' || !code.trim()) throw new TypeError(`${at}.code must be a nonempty string`);
  }
  return length;
}

/** @param {(key: CountKey) => number} read @returns {Counts} */
function countsFrom(read) {
  return /** @type {Counts} */ (Object.fromEntries(COUNT_KEYS.map((key) => [key, read(key)])));
}

/** @returns {Totals} */
function emptyTotals() {
  return { samples: 0, counts: countsFrom(() => 0),
    latency: { samples: 0, minMs: null, maxMs: null, overBudget: 0 } };
}

/** @param {unknown} input @param {string} path @returns {Budget} */
function readBudget(input, path) {
  const record = requireRecord(input, path);
  const limit = ownData(record, 'renderMs', path);
  return Object.freeze({
    renderMs: limit === undefined ? null : duration(limit, `${path}.renderMs`),
    ...countsFrom((key) => {
      const value = ownData(record, key, path);
      return value === undefined ? 0 : count(value, `${path}.${key}`);
    }),
  });
}

/**
 * Start an isolated telemetry session. Supply per-surface render limits in milliseconds and optional limits
 * on cumulative event counts. Event limits default to zero. A surface needs a render limit and a timed sample
 * to pass. Use either email or mail for the Email budget.
 * @param {Options} [options] @returns {TelemetrySession}
 */
export function createTelemetrySession(options = {}) {
  requireRecord(options, 'options');
  const input = ownData(options, 'budgets', 'options');
  /** @type {Map<Surface, Budget>} */
  const budgets = new Map();
  if (input !== undefined) {
    const record = requireRecord(input, 'budgets');
    for (const key of Object.getOwnPropertyNames(record)) {
      const surface = normalizeSurfaceId(key);
      if (budgets.has(surface)) throw new RangeError('Provide a single budget per surface');
      budgets.set(surface, readBudget(ownData(record, key, 'budgets'), `budgets.${key}`));
    }
  }
  const defaultBudget = readBudget({}, 'budgets');
  const surfaces = new Map(TIER1_SURFACE_IDS.map((id) => [id, {
    budget: budgets.get(id) ?? defaultBudget, totals: emptyTotals(),
  }]));
  const session = Object.freeze({ kind: /** @type {const} */ ('surface-telemetry') });
  sessions.set(session, { surfaces, rollup: emptyTotals() });
  return session;
}

/** @param {TelemetrySession} session */
function sessionState(session) {
  const state = sessions.get(session);
  if (!state) throw new TypeError('Expected a telemetry session from createTelemetrySession');
  return state;
}

/** @param {Totals} totals @param {Counts} events @param {number | null} elapsed @param {number | null} limit */
function addSample(totals, events, elapsed, limit) {
  const { latency } = totals;
  return {
    samples: count(totals.samples + 1, 'sample total'),
    counts: countsFrom((key) => count(totals.counts[key] + events[key], `${key} total`)),
    latency: elapsed === null ? latency : {
      samples: latency.samples + 1,
      minMs: Math.min(latency.minMs ?? elapsed, elapsed),
      maxMs: Math.max(latency.maxMs ?? elapsed, elapsed),
      overBudget: latency.overBudget + Number(limit !== null && elapsed > limit),
    },
  };
}

/**
 * Record a timed render, event counts, or both. An event field accepts a count or a dense array of findings
 * with an own code, such as an accessibility or parity audit's issues. Omitted event counts contribute zero.
 * @param {TelemetrySession} session @param {Sample} sample
 */
export function recordSurfaceSample(session, sample) {
  const state = sessionState(session);
  requireRecord(sample, 'sample');
  const id = normalizeSurfaceId(ownData(sample, 'surface', 'sample'));
  const render = ownData(sample, 'renderMs', 'sample');
  const elapsed = render === undefined ? null : duration(render, 'sample.renderMs');
  let hasEvents = false;
  const events = countsFrom((key) => {
    const value = ownData(sample, key, 'sample');
    if (value === undefined) return 0;
    hasEvents = true;
    return eventCount(value, `sample.${key}`);
  });
  if (elapsed === null && !hasEvents) throw new TypeError('Provide a render duration or event counts');

  const bucket = state.surfaces.get(id);
  const totals = addSample(bucket.totals, events, elapsed, bucket.budget.renderMs);
  const rollup = addSample(state.rollup, events, elapsed, bucket.budget.renderMs);
  bucket.totals = totals;
  state.rollup = rollup;
}

/** @param {Surface} surface @param {Bucket} bucket */
function bottlenecks(surface, { totals, budget }) {
  /** @type {Reason[]} */
  const reasons = [];
  /** @param {string} code @param {number | null} actual @param {number | null} limit */
  const add = (code, actual, limit) => reasons.push(Object.freeze({ surface, code, actual, limit }));
  for (const key of COUNT_KEYS) {
    if (totals.counts[key] > budget[key]) add(key, totals.counts[key], budget[key]);
  }
  const { maxMs, overBudget } = totals.latency;
  if (budget.renderMs === null) add('missingLatencyBudget', maxMs, null);
  if (maxMs === null) add('missingRenderSample', null, budget.renderMs);
  if (overBudget > 0) add('renderMs', maxMs, budget.renderMs);
  return Object.freeze(reasons.sort((a, b) => a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
}

/** @param {Totals} totals @param {readonly Reason[]} reasons */
function snapshot(totals, reasons) {
  return Object.freeze({
    samples: totals.samples,
    counts: Object.freeze({ ...totals.counts }),
    latency: Object.freeze({ ...totals.latency }),
    budgetPassed: reasons.length === 0,
    bottlenecks: reasons,
  });
}

/**
 * Snapshot in registry order, sorting each surface's bottlenecks by code. Rollup latency counts each render
 * against its own surface limit. The rollup passes when all Tier-1 surface budgets pass.
 * @param {TelemetrySession} session
 */
export function summarizeTelemetry(session) {
  const state = sessionState(session);
  const entries = TIER1_SURFACE_IDS.map((id) => {
    const bucket = state.surfaces.get(id);
    const summary = snapshot(bucket.totals, bottlenecks(id, bucket));
    return /** @type {const} */ ([id, Object.freeze({ ...summary, budget: bucket.budget })]);
  });
  const reasons = Object.freeze(entries.flatMap(([, result]) => result.bottlenecks));
  const surfaces = /** @type {Readonly<Record<Surface, (typeof entries)[number][1]>>} */ (
    Object.freeze(Object.fromEntries(entries))
  );
  return Object.freeze({ surfaces, rollup: snapshot(state.rollup, reasons) });
}
