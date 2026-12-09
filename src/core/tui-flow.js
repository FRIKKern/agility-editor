import { fieldPath, isRecord } from '../model/binding.js';
import { transformWebToTui } from '../ops/tui-transform.js';

/** @typedef {import('../ops/tui-transform.js').WebSection} WebSection */
/** @typedef {import('../ops/tui-transform.js').Options & { rows?: number }} Options */
/** @typedef {import('../model/types.js').Finding & { blockId: string }} FlowFinding */
/** @typedef {{ blockId: string, level: number, title: string }} Heading */
/** @typedef {{ next: string | null, previous: string | null }} FocusLinks */
/** @typedef {{ blockId: string | null, scrollTop: number }} Focus */

const ACTIONS = new Set(['action', 'link', 'button']);

/** @param {string | null} field */
function bindingPath(field) {
  const key = field?.startsWith('doc.') ? field.slice(4) : field;
  return fieldPath(key) ? `doc.${key}` : null;
}

/**
 * Plan one Web section in its authored reading order. The transform supplies cell areas and focus order.
 * Every pane is a focus stop, including read-only panes and panes below the viewport.
 * @param {WebSection} section @param {Options} [options]
 */
export function planTuiFlow(section, { cols = 80, rows = 24, frame, readOnly } = {}) {
  if (!Number.isSafeInteger(rows) || rows < 1) throw new RangeError('terminal rows must be a positive integer');
  const surface = transformWebToTui(section, { cols, frame, readOnly });
  const { nodes, readingOrder, focusOrder } = surface;
  /** @type {FlowFinding[]} */ const findings = [];
  /** @type {Heading[]} */ const headings = [];
  for (const [index, { block, id, title }] of nodes.entries()) {
    if (block.type !== 'heading') continue;
    const path = `blocks[${index}].level`;
    const level = block.level ?? 2;
    if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > 6) {
      findings.push({ code: 'heading-level', blockId: id, path, message: 'Use a heading level from 1 to 6.' });
      continue;
    }
    const previous = headings.at(-1)?.level;
    if (previous !== undefined && level > previous + 1) findings.push({
      code: 'heading-skip', blockId: id, path, message: `The heading jumps from level ${previous} to ${level}.`,
    });
    headings.push({ blockId: id, level, title });
  }

  const targets = Object.fromEntries(nodes.map(({ id, block, area, fieldKey, editable }) => [id, {
    blockId: id, type: block.type, area, editable,
    interactive: ACTIONS.has(block.type) && block.disabled !== true,
    bindingPath: bindingPath(fieldKey),
  }]));
  /** @type {Record<string, FocusLinks>} */
  const focusLinks = Object.fromEntries(focusOrder.map((id, index) => [id, {
    next: focusOrder[index + 1] ?? null,
    previous: focusOrder[index - 1] ?? null,
  }]));
  return {
    viewport: { cols, rows }, contentRows: surface.rows, frame: surface.frame, readOnly: surface.readOnly,
    readingOrder, headings, focusOrder, targets, focusLinks, findings,
  };
}

/** @typedef {ReturnType<typeof planTuiFlow>} FlowPlan */

/**
 * Step from a block ID with the given scroll offset (rows above the viewport). Unknown keys are unhandled.
 * Tab and Shift+Tab enter from the respective end and leave at the opposite boundary. Escape exits directly.
 * Up and Down follow reading order and stop at its ends. Home and End jump to the first and last pane.
 * @param {FlowPlan} plan @param {string} key @param {Partial<Focus>} [focus]
 */
export function moveTuiFocus(plan, key, { blockId = null, scrollTop = 0 } = {}) {
  const { focusOrder, focusLinks, targets, viewport, contentRows } = plan;
  const current = blockId !== null && Object.hasOwn(focusLinks, blockId) ? focusLinks[blockId] : null;
  const first = focusOrder[0] ?? null;
  const last = focusOrder.at(-1) ?? null;
  /** @type {string | null} */ let destination;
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

  const { rows } = viewport;
  const offset = Number.isSafeInteger(scrollTop) ? Math.max(0, Math.min(scrollTop, contentRows - rows)) : 0;
  if (destination === null) return { blockId: null, bindingPath: null, scrollTop: offset };
  const { area, bindingPath: field } = targets[destination];
  const top = area[0] - 1;
  const bottom = area[2] - 1;
  // Reveal the full pane with the smallest scroll change. A taller pane starts at its first row.
  return { blockId: destination, bindingPath: field, scrollTop: Math.min(top, Math.max(offset, bottom - rows)) };
}

/** @param {string} id @param {keyof FocusLinks} direction */
const linkPath = (id, direction) => `focusLinks[${JSON.stringify(id)}].${direction}`;

/**
 * Audit the host's Tab and Shift+Tab routes. Each stop needs both destinations, with null representing exit.
 * A cycle in either direction traps that key, including cycles in routes disconnected from the entry stop.
 * @param {FlowPlan} plan @param {unknown} [links] @returns {FlowFinding[]}
 */
export function auditTuiFocus(plan, links = plan.focusLinks) {
  /** @type {FlowFinding[]} */ const findings = [];
  const stops = new Set(plan.focusOrder);
  const routes = isRecord(links) ? links : {};
  for (const direction of /** @type {const} */ (['next', 'previous'])) {
    const key = direction === 'next' ? 'Tab' : 'Shift+Tab';
    const order = direction === 'next' ? plan.focusOrder : plan.focusOrder.toReversed();
    /** @type {Map<string, string | null | undefined>} */ const edges = new Map();
    for (const blockId of order) {
      const route = Object.hasOwn(routes, blockId) ? routes[blockId] : undefined;
      const value = isRecord(route) && Object.hasOwn(route, direction) ? route[direction] : undefined;
      const valid = value === null || (typeof value === 'string' && stops.has(value));
      edges.set(blockId, valid ? /** @type {string | null} */ (value) : undefined);
      if (!valid) findings.push({ code: 'focus-target', blockId, path: linkPath(blockId, direction),
        message: `${key} needs a known focus stop or an explicit exit.` });
    }

    const checked = new Set();
    /** @type {Set<string>} */ let reachable = new Set();
    for (const [index, blockId] of order.entries()) {
      if (index > 0 && !reachable.has(blockId)) findings.push({
        code: 'focus-unreachable', blockId, path: linkPath(blockId, direction),
        message: `${key} cannot reach this stop from its entry.`,
      });
      if (checked.has(blockId)) continue;
      /** @type {Set<string>} */ const walk = new Set();
      let stop = blockId;
      while (stop != null && !checked.has(stop)) {
        walk.add(stop);
        const next = edges.get(stop);
        if (walk.has(next)) {
          findings.push({ code: 'focus-trap', blockId: stop, path: linkPath(stop, direction),
            message: `${key} returns to an earlier stop without an exit.` });
          break;
        }
        stop = next;
      }

      if (index === 0) {
        reachable = walk;
        if (stop === null && walk.size === order.length) {
          const mismatch = [...walk].find((id, at) => id !== order[at]);
          if (mismatch !== undefined) findings.push({
            code: 'focus-order', blockId: mismatch, path: linkPath(mismatch, direction),
            message: `${key} visits the stops out of reading order.`,
          });
        }
      }
      for (const id of walk) checked.add(id);
    }
  }
  return findings;
}
