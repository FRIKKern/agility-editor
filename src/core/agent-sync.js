// Seam 5 point 5. Reconcile accepted draft revisions and keep the newest attributed agent steps.
// The host supplies revisions from the draft history and uses the current revision as its write fence.

import { titleOf, UNDO_LIMIT } from '../history/labels.js';
import { PERSON } from '../history/stack.js';

/** @typedef {{ _rev: string, [key: string]: unknown }} Snapshot */
/** @typedef {{ rev: string, prevRev: string, actor: string, label: string, before: Snapshot, after: Snapshot,
 *   fields: string[] }} Edit */
/** @typedef {Edit & { humanRev: string | null }} Entry */
/** @typedef {{ path: (string | number)[], current?: unknown, restored?: unknown }} Loss */
/** @typedef {{ targetRev: string, ifRev: string }} Restore */
/** @typedef {Restore & { lostHumanEdits: Loss[] }} RestoreOffer */
/** @typedef {{ ok: false, reason: 'human-edit-after-agent', restoreOffer: RestoreOffer }} BlockedUndo */
/** @typedef {{ ok: false, reason: 'nothing-to-undo' }} EmptyUndo */
/** @typedef {({ ok: true } & Restore) | BlockedUndo | EmptyUndo} UndoPreview */
/** @typedef {{ ok: false, reason: 'stale-revision' }} StaleRevision */
/** @typedef {{ ok: true } | StaleRevision} AcceptedWrite */

/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && Boolean(value.trim());

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Compare JSON values independently of the order in which object keys arrived.
 * @param {unknown} a @param {unknown} b
 */
function equal(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equal(v, b[i]));
  if (!object(a) || !object(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && equal(a[key], b[key]));
}

/**
 * A loss is a current value that differs from both the agent's result and the restore target. Report nested fields
 * when the agent and human revisions share a structure. Report a list with different lengths at the list path.
 * An omitted current or restored value marks an absent field.
 * @param {unknown} target @param {unknown} agent @param {unknown} current
 * @param {Loss[]} losses @param {(string | number)[]} path
 */
function collectLosses(target, agent, current, losses, path = []) {
  if (object(agent) && object(current)) {
    const keys = new Set([...Object.keys(current), ...Object.keys(agent)]);
    for (const key of keys) {
      if (path.length === 0 && key === '_rev') continue;
      collectLosses(own(target, key), own(agent, key), own(current, key), losses, [...path, key]);
    }
  } else if (Array.isArray(agent) && Array.isArray(current) && agent.length === current.length
    && (!Array.isArray(target) || target.length === current.length)) {
    const list = Array.isArray(target) ? target : [];
    current.forEach((value, i) => collectLosses(list[i], agent[i], value, losses, [...path, i]));
  } else if (!equal(current, agent) && !equal(current, target)) {
    losses.push({ path, ...(current !== undefined && { current }), ...(target !== undefined && { restored: target }) });
  }
}

/** @param {unknown} value @param {string} key */
const own = (value, key) => object(value) && Object.hasOwn(value, key) ? value[key] : undefined;

/**
 * A draft's revision and its agent Undo steps. Feed every accepted revision to record(), including revisions from
 * history's PERSON actor. Every other actor is a token name. The input snapshots and history are detached on read.
 * @param {Snapshot} initial A JSON snapshot carrying a nonempty _rev.
 */
export function createAgentSync(initial) {
  if (!object(initial) || !named(initial._rev)) throw new TypeError('The starting snapshot needs a revision');

  let current = structuredClone(initial);
  const seenRevs = new Set([current._rev]);
  /** @type {Entry[]} */ const entries = [];
  /** The last human revision still represented in the current contents. @type {string | null} */
  let humanRev = null;

  const fresh = (/** @type {string} */ rev) => named(rev) && !seenRevs.has(rev);
  const stale = () => /** @type {StaleRevision} */ ({ ok: false, reason: 'stale-revision' });

  /** @returns {UndoPreview} */
  function previewUndo() {
    const entry = entries.at(-1);
    if (!entry) return { ok: false, reason: 'nothing-to-undo' };
    const fence = { targetRev: entry.prevRev, ifRev: current._rev };
    if (entry.humanRev === humanRev) return { ok: true, ...fence };

    /** @type {Loss[]} */ const losses = [];
    collectLosses(entry.before, entry.after, current, losses);
    return {
      ok: false, reason: 'human-edit-after-agent',
      restoreOffer: { ...fence, lostHumanEdits: structuredClone(losses) },
    };
  }

  /** @param {Entry} entry @param {string} rev @returns {{ ok: true }} */
  function take(entry, rev) {
    current = { ...entry.before, _rev: rev };
    seenRevs.add(rev);
    humanRev = entry.humanRev;
    entries.pop();
    return { ok: true };
  }

  return {
    get rev() { return current._rev; },
    get snapshot() { return structuredClone(current); },
    title() { return titleOf('undo', entries.at(-1)?.actor ?? ''); },
    steps() {
      return entries.map(({ rev, prevRev, actor, label, fields }) =>
        ({ rev, prevRev, actor, label: actor, editLabel: label, fields: [...fields] })).reverse();
    },

    /**
     * Record one accepted edit. An agent revision contributes one step, regardless of how many fields changed.
     * Field names are source metadata. The actual restore preview comes from the snapshots.
     * @param {Edit} edit @returns {AcceptedWrite | { ok: false, reason: 'invalid-edit' }}
     */
    record(edit) {
      if (!edit) return { ok: false, reason: 'invalid-edit' };
      const { rev, prevRev, actor, label, before, after, fields } = edit;
      if (prevRev !== current._rev || !fresh(rev) || before?._rev !== prevRev || after?._rev !== rev) return stale();
      if (!object(before) || !object(after) || !named(actor) || typeof label !== 'string'
        || !Array.isArray(fields) || !fields.every(named) || !equal(before, current))
        return { ok: false, reason: 'invalid-edit' };

      const next = structuredClone(after);
      if (actor === PERSON) humanRev = rev;
      else {
        entries.push({ rev, prevRev, actor, label, before: current, after: next, fields: [...fields], humanRev });
        if (entries.length > UNDO_LIMIT) entries.shift();
      }
      current = next;
      seenRevs.add(rev);
      return { ok: true };
    },

    /** Preview before submitting a write. A blocked Undo returns a fenced offer for explicit confirmation. */
    previewUndo,

    /**
     * Complete an accepted Undo. Use the fence from previewUndo() and the fresh revision returned by the host.
     * @param {{ ifRev: string, rev: string }} write @returns {AcceptedWrite | BlockedUndo | EmptyUndo}
     */
    undo({ ifRev, rev }) {
      if (ifRev !== current._rev) return stale();
      const preview = previewUndo();
      if (preview.ok === false) return preview;
      return fresh(rev) ? take(entries.at(-1), rev) : stale();
    },

    /**
     * Complete an accepted restore after confirmation. The same target and fence must still be available.
     * @param {Restore & { rev: string }} write
     * @returns {AcceptedWrite | { ok: false, reason: 'restore-unavailable' }}
     */
    applyRestore({ targetRev, ifRev, rev }) {
      if (ifRev !== current._rev || !fresh(rev)) return stale();
      const entry = entries.at(-1);
      if (!entry || entry.prevRev !== targetRev || entry.humanRev === humanRev)
        return { ok: false, reason: 'restore-unavailable' };
      return take(entry, rev);
    },
  };
}
