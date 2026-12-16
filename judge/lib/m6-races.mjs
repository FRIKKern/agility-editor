// The two-client race generator behind judge/m6-two-client-merge.test.mjs (M6.1, M6.2): a base draft with two
// sections (one with a stored derived compact frame, one with an implied one), a fixed-seed stream, and clients that
// make ops of every arrangement verb on their own session and stamp the ones it accepted.

import { createSession } from '../../src/core/session.js';

/** @typedef {import('../../src/history/trace-merge.js').StampedOp} StampedOp */

export const PROTO = ['__proto__', 'constructor', 'prototype'];
export const COLS = { wide: 12, compact: 8 };

/** @returns {any} */
export const base = () => ({
  _rev: 'r0', type: 'page', title: 'Many hands',
  sections: [
    {
      id: 's1', type: 'section',
      blocks: [{ id: 'h1', type: 'heading', heading: 'Hi' }, { id: 'img', type: 'image' }, { id: 'txt', type: 'text' }],
      layout: {
        mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
        frames: {
          wide: { cols: 12, ref: true, places: { h1: { area: [1, 1, 3, 13] }, img: { area: [3, 1, 6, 13] },
            txt: { area: [6, 1, 8, 13] } } },
          compact: { cols: 8 },
        },
        relations: [{ rel: 'lead', block: 'h1' }, { rel: 'align', edge: 'left', blocks: ['h1', 'img'] }],
      },
    },
    {
      // No stored compact frame: the first pin or place there stores the implied one.
      id: 's2', type: 'section', variant: 'inset',
      blocks: [{ id: 'q1', type: 'text' }, { id: 'q2', type: 'text' }],
      layout: {
        mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
        frames: { wide: { cols: 12, ref: true } },
        relations: [{ rel: 'align', edge: 'top', blocks: ['q1', 'q2'] }],
      },
    },
  ],
});
/** @returns {import('../../src/model/binding.js').DocSchema} */
export const schema = () => ({ type: 'page', fields: [{ name: 'title', title: 'Title', type: 'string' }] });

/** mulberry32: the same stream on every run and every machine. @param {number} seed */
export function random(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** @param {() => number} rnd @param {number} n */
export const int = (rnd, n) => Math.floor(rnd() * n);
/** @template T @param {() => number} rnd @param {T[]} list @returns {T} */
export const pick = (rnd, list) => list[int(rnd, list.length)];
/** @template T @param {() => number} rnd @param {T[]} list */
export function shuffle(rnd, list) {
  const out = [...list];
  for (let k = out.length - 1; k > 0; k -= 1) {
    const j = int(rnd, k + 1);
    [out[k], out[j]] = [out[j], out[k]];
  }
  return out;
}

/** Stacked boxes for every block of a section: what a client sends to pin a derived frame. @param {any} section
 * @param {string} frame @param {number} shift */
export const boxes = (section, frame, shift = 0) => Object.fromEntries(section.blocks.map((/** @type {any} */ b, k) =>
  [b.id, { area: [2 * k + 1 + shift, 1, 2 * k + 3 + shift, COLS[frame] + 1] }]));
/** @param {any} doc @param {string} id */
export const sectionOf = (doc, id) => doc.sections.find((/** @type {any} */ s) => s.id === id);
/** @param {any} section @param {string} frame */
export const frameIn = (section, frame) =>
  Object.hasOwn(section.layout.frames, frame) ? section.layout.frames[frame] : null;
export const pinned = (/** @type {any} */ f) => f !== null && f.places !== null && typeof f.places === 'object';

/** One op a client could make on its own view of the draft, of the given kind. Returns null when the view has no
 * such op to make (the generator then picks another kind). @param {() => number} rnd @param {any} doc
 * @param {string} client @param {string} kind @param {number} serial @returns {any} */
export function makeOp(rnd, doc, client, kind, serial) {
  // Most ops go to s1, so the two clients often write the same frame, place and relation list.
  const section = rnd() < 0.7 ? doc.sections[0] : doc.sections[1];
  const s = section.id, ids = section.blocks.map((/** @type {any} */ b) => b.id);
  const frame = pick(rnd, ['wide', 'compact']), f = frameIn(section, frame);
  const relations = section.layout.relations;
  switch (kind) {
    case 'place': {
      const cols = COLS[frame], c0 = 1 + int(rnd, cols), r0 = 1 + int(rnd, 8);
      const id = pick(rnd, ids);
      if (pinned(f) && Object.hasOwn(f.places, id) && rnd() < 0.15) {
        return { op: 'place', section: s, frame, id, area: null };
      }
      return {
        op: 'place', section: s, frame, id, area: [r0, c0, r0 + 1 + int(rnd, 3), c0 + 1 + int(rnd, cols + 1 - c0)],
        ...(rnd() < 0.3 && { z: int(rnd, 4) }), ...(rnd() < 0.2 && { focal: [int(rnd, 5) / 4, int(rnd, 5) / 4] }),
        ...(!pinned(f) && { derived: boxes(section, frame, int(rnd, 2)) }),
      };
    }
    case 'pin': return { op: 'pin-frame', section: s, frame, pin: { by: client, reason: `hold ${serial}` },
      ...(pinned(f) && rnd() < 0.4 ? {} : { places: boxes(section, frame, int(rnd, 3)) }) };
    case 'unpin': return { op: 'pin-frame', section: s, frame, pin: null };
    // pin: null with places keeps the frame pinned and drops only its pin note.
    case 'unpin-places':
      return { op: 'pin-frame', section: s, frame, pin: null, places: boxes(section, frame, int(rnd, 2)) };
    case 'variant': return { op: 'set-section-variant', section: s, variant: pick(rnd, ['wide', 'inset', null]) };
    case 'relate': case 'relate-at': case 'relate-dup': {
      const relation = kind === 'relate-dup'
        ? (relations.length ? structuredClone(pick(rnd, relations)) : null)
        : rnd() < 0.3 ? { rel: 'lead', block: pick(rnd, ids) } : { rel: 'align',
          edge: pick(rnd, ['top', 'bottom', 'left', 'right']), blocks: shuffle(rnd, ids).slice(0, 2) };
      if (!relation) return null;
      return { op: 'relate', section: s, relation,
        ...((kind !== 'relate' || rnd() < 0.3) && { at: int(rnd, relations.length + 1) }) };
    }
    case 'unrelate': return relations.length ? { op: 'unrelate', section: s, index: int(rnd, relations.length) } : null;
    case 'insert': return { op: 'insert-after', section: s, afterId: pick(rnd, ids),
      block: { id: `${client}${serial}`, type: pick(rnd, ['text', 'image', 'heading']) } };
    case 'remove': return { op: 'remove-block', section: s, id: pick(rnd, ids) };
    default: throw new Error(kind);
  }
}

/** The kinds of op a client makes, weighted by how often they come up. */
export const KINDS = ['place', 'place', 'place', 'pin', 'unpin', 'unpin-places', 'variant', 'relate', 'relate-at',
  'relate-at', 'relate-dup', 'unrelate', 'insert', 'remove', 'remove'];

/** An op naming a prototype key where a name goes. Whatever a client did with it, a merge must refuse it.
 * @param {() => number} rnd @returns {any} */
export const protoOp = (rnd) => {
  const name = pick(rnd, PROTO);
  return pick(rnd, [
    { op: 'place', section: 's1', frame: 'wide', id: name, area: [1, 1, 2, 3] },
    { op: 'pin-frame', section: 's1', frame: name, pin: null },
    { op: 'insert-after', section: 's1', afterId: 'h1', block: { id: name, type: 'text' } },
    { op: 'insert-after', section: 's2', afterId: name, block: { id: 'x', type: 'text' } },
    { op: 'remove-block', section: 's2', id: name },
    { op: 'set-section-variant', section: name, variant: 'wide' },
    { op: 'relate', section: 's1', relation: { rel: 'lead', block: name } },
  ]);
};

/** A client's trace: ops its own session accepted in turn, stamped with rising lamports. Some lamports repeat the
 * other client's, so ties are broken by client id and seq. @param {() => number} rnd @param {string} client
 * @param {Record<string, number>} tally */
export function clientTrace(rnd, client, tally) {
  const session = createSession(base(), schema());
  /** @type {StampedOp[]} */ const trace = [];
  let lamport = 0;
  const want = 2 + int(rnd, 6);
  for (let tries = 0; trace.length < want && tries < 40; tries += 1) {
    const { doc, rev } = session.getSnapshot();
    const kind = pick(rnd, KINDS);
    const op = makeOp(rnd, doc, client, kind, tries);
    if (!op) continue;
    if (!session.applyUserOp(op, { ifRev: rev, rev: `${client}${tries}` }).ok) continue;
    tally[kind] = (tally[kind] ?? 0) + 1;
    lamport += 1 + int(rnd, 2);
    trace.push({ clientId: client, seq: trace.length + 1, lamport, op });
  }
  if (rnd() < 0.25) {
    const op = protoOp(rnd);
    // A client may hold it (a block named constructor is a valid draft on its own) or send it unaccepted, as a
    // faulty client would: either way the merge must refuse it.
    const { rev } = session.getSnapshot();
    session.applyUserOp(op, { ifRev: rev, rev: `${client}-proto` });
    tally.proto = (tally.proto ?? 0) + 1;
    trace.push({ clientId: client, seq: trace.length + 1, lamport: lamport + 1, op });
  }
  return trace;
}
