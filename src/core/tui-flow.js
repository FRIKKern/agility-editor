// A Web section's Terminal reading and focus flow: plan it, step focus through it, and audit a host's Tab routes.
// Options, plans, focus and routes are read once per key as own enumerable data (./tui-flow-data.js): a getter, a
// trap or a revoked proxy is a fresh TypeError, and no prototype supplies a value. Built-ins are taken at load and
// called through the saved Reflect.apply, and output keys are defined, so a replaced built-in or a planted setter
// changes nothing. The section reaches the transform as an own-data copy, and its options as a record with no
// prototype.
import { fieldPath } from '../model/binding.js';
import { copyOwn } from '../model/own-data.js';
import { transformWebToTui } from '../ops/tui-transform.js';
import { call, list, num, push, put, record, recordOrNone, refuse } from './tui-flow-data.js';

const GLOBAL = globalThis, { isSafeInteger: isSafe, isInteger: isInt } = GLOBAL.Number, { max, min } = GLOBAL.Math;
const construct = GLOBAL.Reflect.construct, stringify = GLOBAL.JSON.stringify, RangeErr = GLOBAL.RangeError;
const { startsWith, slice } = GLOBAL.String.prototype;

/** @typedef {import('../ops/tui-transform.js').WebSection} WebSection */
/** @typedef {import('../ops/tui-transform.js').Options & { rows?: number }} Options */
/** @typedef {import('./tui-flow-data.js').FlowFinding} FlowFinding */
/** @typedef {import('./tui-flow-data.js').Heading} Heading */
/** @typedef {import('./tui-flow-data.js').FocusLinks} FocusLinks */
/** @typedef {{ blockId: string | null, scrollTop: number }} Focus */

/** @type {Record<string, true>} */ const ACTIONS = { __proto__: null, action: true, link: true, button: true };
/** @param {unknown[]} items @param {number} at */
const item = (items, at) => (at >= 0 && at < items.length ? items[at] ?? null : null);

/** @param {unknown} field */
function bindingPath(field) {
  if (typeof field !== 'string') return null;
  const key = call(startsWith, ['doc.'], field) ? call(slice, [4], field) : field;
  return fieldPath(key) ? `doc.${key}` : null;
}

/**
 * Plan one Web section in its authored reading order. The transform supplies cell areas and focus order.
 * Every pane is a focus stop, including read-only panes and panes below the viewport.
 * @param {WebSection} section @param {Options} [options] @returns {FlowPlan}
 */
export function planTuiFlow(section, options) {
  const set = record(options, 'options', true);
  const cols = set.cols === undefined ? 80 : set.cols, rows = set.rows === undefined ? 24 : set.rows;
  if (!call(isSafe, [rows]) || rows < 1) throw construct(RangeErr, ['terminal rows must be a positive integer']);
  const surface = record(transformWebToTui(copyOwn(section),
    /** @type {any} */ ({ __proto__: null, cols, frame: set.frame, readOnly: set.readOnly })), 'surface');
  const nodes = list(surface.nodes, 'surface'), focusOrder = list(surface.focusOrder, 'surface');
  /** @type {FlowFinding[]} */ const findings = [];
  /** @type {Heading[]} */ const headings = [];
  /** @type {FlowPlan["targets"]} */ const targets = {};
  /** @type {FlowPlan["focusLinks"]} */ const focusLinks = {};
  for (let index = 0; index < nodes.length; index++) {
    const node = record(nodes[index], 'surface'), block = record(node.block, 'surface'), id = node.id;
    const type = block.type, level = block.level ?? 2, path = `blocks[${index}].level`;
    put(targets, id, { blockId: id, type, area: list(node.area, 'surface'), editable: node.editable,
      interactive: typeof type === 'string' && ACTIONS[type] === true && block.disabled !== true,
      bindingPath: bindingPath(node.fieldKey) });
    if (type !== 'heading') continue;
    if (typeof level !== 'number' || !call(isInt, [level]) || level < 1 || level > 6) {
      push(findings, { code: 'heading-level', blockId: id, path, message: 'Use a heading level from 1 to 6.' });
      continue;
    }
    const previous = headings.length > 0 ? headings[headings.length - 1].level : undefined;
    if (previous !== undefined && level > previous + 1) push(findings, {
      code: 'heading-skip', blockId: id, path, message: `The heading jumps from level ${previous} to ${level}.`,
    });
    push(headings, { blockId: id, level, title: node.title });
  }
  for (let i = 0; i < focusOrder.length; i++) {
    put(focusLinks, focusOrder[i], { next: item(focusOrder, i + 1), previous: item(focusOrder, i - 1) });
  }
  return {
    viewport: { cols, rows }, contentRows: surface.rows, frame: surface.frame, readOnly: surface.readOnly,
    readingOrder: list(surface.readingOrder, 'surface'), headings, focusOrder, findings, targets, focusLinks,
  };
}

/** @typedef {import('./tui-flow-data.js').FlowPlan} FlowPlan */

/**
 * Step from a block ID with the given scroll offset (rows above the viewport). Unknown keys are unhandled.
 * Tab and Shift+Tab enter from the respective end and leave at the opposite boundary. Escape exits directly.
 * Up and Down follow reading order and stop at its ends. Home and End jump to the first and last pane.
 * @param {FlowPlan} plan @param {string} key @param {Partial<Focus>} [focus]
 * @returns {import('./tui-flow-data.js').FocusMove | undefined}
 */
export function moveTuiFocus(plan, key, focus) {
  const p = record(plan, 'plan'), { blockId = null, scrollTop = 0 } = record(focus, 'focus', true);
  const order = list(p.focusOrder, 'plan'), links = record(p.focusLinks, 'plan');
  const current = typeof blockId === 'string' && links[blockId] !== undefined ? record(links[blockId], 'plan') : null;
  const first = item(order, 0), last = item(order, order.length - 1);
  /** @type {unknown} */ let destination;
  switch (key) {
    case 'Tab': destination = current ? current.next : first; break;
    case 'Shift+Tab': destination = current ? current.previous : last; break;
    case 'ArrowDown': destination = current ? current.next ?? blockId : first; break;
    case 'ArrowUp': destination = current ? current.previous ?? blockId : last; break;
    case 'Home': destination = first; break;
    case 'End': destination = last; break;
    case 'Escape': destination = null; break;
    default: return undefined;
  }

  const rows = num(record(p.viewport, 'plan').rows, 'plan'), lowest = num(p.contentRows, 'plan') - rows;
  const offset = call(isSafe, [scrollTop]) ? call(max, [0, call(min, [scrollTop, lowest])]) : 0;
  if (destination === null) return { blockId: null, bindingPath: null, scrollTop: offset };
  if (typeof destination !== 'string') refuse('plan');
  const target = record(record(p.targets, 'plan')[destination], 'plan'), area = list(target.area, 'plan');
  if (area.length !== 4) refuse('plan');
  const top = num(area[0], 'plan') - 1, bottom = num(area[2], 'plan') - 1;
  // Reveal the full pane with the smallest scroll change. A taller pane starts at its first row.
  return { blockId: destination, bindingPath: target.bindingPath,
    scrollTop: call(min, [top, call(max, [offset, bottom - rows])]) };
}

/** @param {string} id @param {keyof FocusLinks} direction */
const linkPath = (id, direction) => `focusLinks[${call(stringify, [id])}].${direction}`;
/**
 * Audit the host's Tab and Shift+Tab routes. Each stop needs both destinations, with null representing exit.
 * A cycle in either direction traps that key, including cycles in routes disconnected from the entry stop.
 * @param {FlowPlan} plan @param {unknown} [links] @returns {FlowFinding[]}
 */
export function auditTuiFocus(plan, links) {
  /** @type {FlowFinding[]} */ const findings = [];
  const p = record(plan, 'plan'), forward = list(p.focusOrder, 'plan');
  const routes = recordOrNone(links === undefined ? p.focusLinks : links, 'links');
  /** @type {Record<string, true>} */ const stops = { __proto__: null };
  for (let i = 0; i < forward.length; i++) stops[typeof forward[i] === 'string' ? forward[i] : refuse('plan')] = true;
  for (let d = 0; d < 2; d++) {
    const direction = d === 0 ? 'next' : 'previous', key = d === 0 ? 'Tab' : 'Shift+Tab', n = forward.length;
    /** @param {string} blockId @param {string} code @param {string} message */
    const add = (blockId, code, message) =>
      push(findings, { code, blockId, path: linkPath(blockId, direction), message: `${key} ${message}` });
    /** @type {string[]} */ const order = [];
    for (let i = 0; i < n; i++) push(order, forward[d === 0 ? i : n - 1 - i]);
    /** @type {Record<string, string | null | undefined>} */ const edges = { __proto__: null };
    for (let i = 0; i < n; i++) {
      const value = recordOrNone(routes[order[i]], 'links')[direction];
      const valid = value === null || (typeof value === 'string' && stops[value] === true);
      edges[order[i]] = valid ? value : undefined;
      if (!valid) add(order[i], 'focus-target', 'needs a known focus stop or an explicit exit.');
    }

    /** @type {Record<string, true>} */ const checked = { __proto__: null };
    /** @type {Record<string, true>} */ let reachable = { __proto__: null };
    for (let index = 0; index < n; index++) {
      const blockId = order[index];
      if (index > 0 && reachable[blockId] !== true) {
        add(blockId, 'focus-unreachable', 'cannot reach this stop from its entry.');
      }
      if (checked[blockId] === true) continue;
      /** @type {string[]} */ const walk = [];
      /** @type {Record<string, true>} */ const seen = { __proto__: null };
      /** @type {string | null | undefined} */ let stop = blockId;
      while (stop != null && checked[stop] !== true) {
        push(walk, stop);
        seen[stop] = true;
        const next = edges[stop];
        if (typeof next === 'string' && seen[next] === true) {
          add(stop, 'focus-trap', 'returns to an earlier stop without an exit.');
          break;
        }
        stop = next;
      }
      if (index === 0) {
        reachable = seen;
        let at = 0;
        while (stop === null && walk.length === n && at < n && walk[at] === order[at]) at++;
        if (stop === null && walk.length === n && at < n) {
          add(walk[at], 'focus-order', 'visits the stops out of reading order.');
        }
      }
      for (let i = 0; i < walk.length; i++) checked[walk[i]] = true;
    }
  }
  return findings;
}
