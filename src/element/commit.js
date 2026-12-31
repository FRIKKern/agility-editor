// Seam 4 acceptance and revision helpers for <bp-agility>: every bp-agility:ops batch carries deep-cloned seam 2
// ops fenced with ifRev and emits { ops, rev } only after acceptance (never fabricating a server rev when bound
// to a doc-id or dataset without an acceptor).

import { growCompact } from '../canvas/article-order.js';
import { isDataRecord } from '../model/intent.js';
import { checkRemoteOp } from './core-ops.js';
import { OpRefused } from '../ops/place.js';
import { closeGestureRows as closeGridRows } from '../ops/close-rows.js';

/** 'planned': the ops are a drop's own (canvas/drop-shown.js), its rows closed already. @typedef {boolean | 'planned'}
 * Arrange */

/** Keyboard preview and pointer commit share one plan. Raw place ops keep their exact areas, and so do planned ones.
 * @param {import('../model/types.js').Section} base @param {any[]} ops @param {Arrange} [arrange] */
export function closeGestureRows(base, ops, arrange = true) {
  if (arrange === 'planned' || !ops.every(({ op }) => op === 'place')) return ops;
  return growCompact(base, ops) ?? closeGridRows(base, ops);
}

/** Advances a local revision string in standalone (unbound) mode when no external acceptor is attached. */
export function nextRev(/** @type {string} */ rev) {
  if (/^\d+$/.test(rev)) return String(Number(rev) + 1);
  return rev ? `${rev}.1` : '1';
}

/** Deep-clones each op and fills in missing section and revision fences. */
export function tagOps(/** @type {any[]} */ ops, /** @type {string} */ sectionId, /** @type {string} */ ifRev) {
  return ops.map((op) => {
    const copy = structuredClone(op);
    return { ...copy, section: copy.section ?? sectionId, ifRev: copy.ifRev ?? ifRev };
  });
}

/** What a step does to `base`, checked, and the ops to send for it.
 * @param {any} history @param {import('../model/types.js').Section} base @param {any[]} rawOps
 * @param {Arrange | undefined} arrange @param {string} rev @returns {[any[], any[]]} */
export function planStep(history, base, rawOps, arrange, rev) {
  const copy = history.copy(rawOps), plan = arrange ? closeGestureRows(base, copy, arrange) : copy;
  return [plan, tagOps(history.prepare(base, plan), base.id, rev)];
}

/** Extracts an accepted revision string from an acceptor result, or throws when invalid. */
export function readAcceptedRev(/** @type {any} */ result) {
  if (typeof result === 'string' && result) return result;
  if (result && typeof result.rev === 'string' && result.rev) return result.rev;
  throw new Error('acceptor must resolve with a non-empty { rev } string');
}

/** @typedef {Record<string, string | number>} FieldRevs */
/** @typedef {{ ifRev: string, ifFieldRev: FieldRevs }} Fence */
/** @typedef {(ops: any[], fence: Fence) => Promise<{ rev: string, field_revs: FieldRevs }>} CoreAcceptor */

export function copyFieldRevs(value) {
  if (!isDataRecord(value) || !Object.values(value).every((v) =>
    typeof v === 'string' ? v.length > 0 : typeof v === 'number' && Number.isSafeInteger(v) && v >= 0))
    throw new Error('Expected a field_revs map of revision tokens');
  return /** @type {FieldRevs} */ (structuredClone(value));
}

const NO_WORDS = 'It didn’t go through. No reason was given in words.';
/** The reason in words, from an app or on the way to it: never `[object Object]`, which is what an object gives.
 * @param {unknown} why */
function inWords(why) {
  try {
    const words = String(why ?? '').replace(/^(\[object \w+\][\s,:;]*)+|[\s,:;]*\[object \w+\]/g, '');
    return words.trim() ? words : NO_WORDS;
  } catch { return NO_WORDS; } // an object that can't be made a text
}

/** Normalize Core errors without exposing arbitrary transport properties or changing the 0.1 event. */
export function errorDetail(/** @type {any} */ err, /** @type {string} */ fallbackCode, core = false) {
  const body = core ? err?.body ?? err : err;
  const e = core && isDataRecord(body?.error) ? { ...body, ...body.error } : body;
  const code = core && typeof e?.error === 'string' ? e.error : fallbackCode;
  const detail = {
    code: typeof e?.code === 'string' ? e.code : code,
    message: inWords(typeof e?.message === 'string' ? e.message : err?.message ?? err),
  };
  if (!core) return detail;
  const fields = Array.isArray(e?.fields) ? e.fields : [];
  const status = err?.status ?? e?.status;
  return { ...detail, ...structuredClone({
    fields, rev: e?.rev ?? err?.rev ?? null,
    current: Object.hasOwn(e ?? {}, 'current') ? e.current : fields[0]?.current ?? null,
    path: e?.path ?? fields[0]?.path ?? null,
    retryable: e?.retryable ?? (status >= 500 || (!status && err instanceof TypeError)),
  }), ...(err instanceof OpRefused && e.technical ? { technical: String(e.technical) } : {}) };
}

/** Collapses a lifted keyboard move's intermediate ops into one net place op. */
export function collapseLiftOps(/** @type {any[]} */ ops) {
  if (!ops.length) return [];
  const first = ops[0], last = ops[ops.length - 1];
  return [structuredClone(first.derived ? { ...last, derived: first.derived } : last)];
}

/** @typedef {(name: string, detail: object, guard?: () => boolean) => void} PostEvent */

/**
 * Creates a settlement outbox. `settle(epoch, body)` reserves a slot when a settlement starts; `body` updates state
 * and renders, then posts its events into the slot. Slots reach `emit` in reservation order once the outermost
 * settlement ends, so a request settling inside another one's render or focus never emits its { ops, rev } ahead
 * of the outer batch. An event is dropped once its epoch moves on or its dispatch-time guard returns false.
 * @param {(name: string, detail: object) => void} emit @param {() => number} currentEpoch
 * @returns {(epoch: number, body: (post: PostEvent) => void) => void}
 */
export function createOutbox(emit, currentEpoch) {
  /** @type {{ epoch: number, events: [string, object, (() => boolean) | undefined][] }[]} */ const slots = [];
  let depth = 0, flushing = false;
  const flush = () => {
    if (flushing) return;
    flushing = true;
    try {
      for (let slot = slots.shift(); slot; slot = slots.shift()) {
        for (const [name, detail, guard] of slot.events) {
          if (slot.epoch !== currentEpoch()) break;
          if (guard && !guard()) continue;
          emit(name, detail);
        }
      }
    } finally { flushing = false; }
  };
  return (epoch, body) => {
    /** @type {{ epoch: number, events: [string, object, (() => boolean) | undefined][] }} */
    const slot = { epoch, events: [] };
    slots.push(slot);
    depth += 1;
    try { body((name, detail, guard) => { slot.events.push([name, detail, guard]); }); } finally {
      depth -= 1;
      if (depth === 0) flush();
    }
  };
}

/** Tells the host which blocks are selected: once, and not of a choice that has changed again by then.
 * @param {import('./host-local.js').ControllerHost} host @param {() => number} gen a new number for each choice */
export function choiceTeller(host, gen) {
  let last = '';
  return {
    reset() { last = ''; },
    /** History remembers the first id even when removed, so Redo can warn about unwritten letters.
     * Return the same list if the choice survives.
     * @param {import('../model/types.js').Section} section @param {string[]} ids */
    keep(section, ids) {
      if (!ids.length) return ids;
      const present = new Set(section.blocks.map(b => b.id));
      const kept = ids.filter(id => present.has(id));
      return kept.length === ids.length ? ids : kept;
    },
    /** @param {import('./proof.js').EditorOp[]} ops @param {Arrange} arrange @param {FocusPlan | null} target
     * @param {boolean | 'key'} refocus @param {(ids?: string[]) => any} selection */
    plan(ops, arrange, target, refocus, selection) {
      const at = gen(), ids = selectionAfter(ops, arrange, target), before = selection();
      const removes = ops.some(op => op.op === 'remove-block');
      return {
        ids, repair: removes || !!ids, late: { before, after: before },
        step: { before, after: ids ? selection(ids) : before, own: arrange || target, group: target?.group },
        follow: () => !!ids && gen() === at,
        focus: () => (!removes || gen() === at) && refocus,
      };
    },
    emit(/** @type {string} */ name, /** @type {any} */ detail) {
      if (name === 'select' && Array.isArray(detail?.ids)) last = detail.ids.join('\0');
      host.onEmit(name, detail);
    },
    /** @param {PostEvent} post @param {string[]} selected @param {number} at @param {boolean} [compare] */
    tell(post, selected, at, compare = true) {
      const ids = [...selected], want = () => gen() === at && (!compare || ids.join('\0') !== last);
      if (want()) post('select', { ids }, want);
    },
  };
}

/** Accept parsed responses and fetch Responses. HTTP failures can arrive on either Promise branch. */
async function coreResult(result, failed = false) {
  if (typeof result?.json === 'function') {
    const response = result;
    const body = await response.json().catch(() => ({}));
    result = { ...body, status: response.status, ok: response.ok };
  }
  if (failed || result?.ok === false || result?.error ||
      (result?.status !== undefined && !(result.status >= 200 && result.status < 300))) throw result;
  if (typeof result?.rev !== 'string' || !result.rev) throw new Error('Expected a non-empty revision');
  return { rev: result.rev, field_revs: copyFieldRevs(result.field_revs) };
}

/**
 * @param {((ops: any[], fence: any) => any) | null} accept
 * @param {any[]} ops @param {string} ifRev @param {{ requireAccept?: boolean, ifFieldRev?: FieldRevs }} opts
 * @param {(rev: string, fields?: FieldRevs) => void} onAccepted @param {(err: unknown) => void} onRejected
 * @returns {{ pending: boolean, ok: boolean }}
 */
export function acceptBatch(accept, ops, ifRev, { requireAccept = false, ifFieldRev }, onAccepted, onRejected) {
  const refuse = (err) => {
    onRejected(err);
    return { pending: false, ok: false };
  };
  let res;
  try {
    if (accept || requireAccept || ifFieldRev) ops.forEach(checkRemoteOp);
    if (ops.some((op) => op.ifRev !== undefined && op.ifRev !== ifRev))
      throw new OpRefused('stale-rev', 'The batch was planned for a different revision');
    if (!accept && (requireAccept || ifFieldRev))
      throw new OpRefused('no-acceptor', ifFieldRev ? 'Server acceptance handler required for contract 0.2'
        : 'Server acceptance handler required for doc-id/dataset edits');
    const fence = ifFieldRev ? { ifRev, ifFieldRev: copyFieldRevs(ifFieldRev) } : ifRev;
    if (accept) res = accept(structuredClone(ops), fence);
  } catch (err) { return refuse(err); }
  if (!accept) {
    onAccepted(nextRev(ifRev));
    return { pending: false, ok: true };
  }
  if (ifFieldRev) {
    Promise.resolve(res).then((val) => coreResult(val), (err) => coreResult(err, true))
      .then(({ rev, field_revs }) => onAccepted(rev, field_revs), onRejected);
    return { pending: true, ok: true };
  }
  const finish = (value) => {
    let rev;
    try { rev = readAcceptedRev(value); } catch (err) { return refuse(err); }
    onAccepted(rev);
    return { pending: false, ok: true };
  };
  if (!res || typeof res.then !== 'function') return finish(res);
  res.then(finish, onRejected);
  return { pending: true, ok: true };
}

/** @typedef {{ after?: string[], focus?: boolean, group?: symbol, palette?: boolean,
 *   report: (e?: ReturnType<typeof errorDetail>) => void }} FocusPlan */

/** An explicit focus plan wins. A pointer copy selects the blocks it inserted.
 * @param {import('./proof.js').EditorOp[]} ops @param {Arrange} arrange @param {FocusPlan | null} target */
export function selectionAfter(ops, arrange, target) {
  if (target?.after) return target.after;
  if (!arrange) return null;
  const ids = ops.flatMap(op => op.op === 'insert-after' ? [op.block.id] : []);
  return ids.length ? ids : null;
}
