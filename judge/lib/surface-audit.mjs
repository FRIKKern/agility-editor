import { isDeepStrictEqual } from 'node:util';

const SURFACES = /** @type {const} */ (['web', 'mail', 'tui']);
const MEDIA = new Set(['image', 'figure', 'media', 'video', 'audio', 'embed']);
const hasId = (value) => typeof value === 'string' && value.trim().length > 0;
const hasText = (value) => typeof value === 'string' && /[\p{L}\p{N}]/u.test(value);
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** @typedef {{ field: string, mode?: string, fallback?: string, value?: unknown }} Binding */
/**
 * @typedef {{ id: string, kind: string, bindings?: Binding[], decorative?: boolean,
 *   level?: number, text?: string, alt?: string, fallback?: string }} Block
 * @typedef {{ x: number, y: number, w: number, h: number, content_w: number, content_h: number }} Box
 * @typedef {Block & { box: Box }} Projection
 * @typedef {{ frames: Record<string, Record<string, Projection[]>> }} Snapshot
 * @typedef {{
 *   proof: { reading_order: string[], boxes: object },
 *   surfaces: { web: Snapshot & { blocks: Block[] }, mail: Snapshot, tui: Snapshot }
 * }} SurfaceBundle
 * @typedef {{ check: string, block: string | null, field?: string, frame?: string, width?: number }} Failure
 * @typedef {{ status: 'pass' | 'fail', failures: Failure[] }} Verdict
 * @typedef {(check: string, block: string | null, field?: string) => void} Fail
 */

/** @template {Block} T @param {T[]} rows @param {Fail} fail */
function indexBlocks(rows, fail) {
  /** @type {Map<string, T>} */
  const blocks = new Map();
  if (!Array.isArray(rows) || !rows.length) fail('incomplete', null);
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!hasId(row?.id)) fail('incomplete', null);
    else if (blocks.has(row.id)) fail('reading-order', row.id);
    else {
      if (!hasId(row.kind)) fail('incomplete', row.id);
      blocks.set(row.id, row);
    }
  }
  return blocks;
}

/** Compare the common subsequences so a missing block does not blame its neighbors.
 * @param {Set<string>} authored @param {Map<string, Block>} blocks @param {Fail} fail
 */
function checkOrder(authored, blocks, fail) {
  const shared = [...blocks.keys()].filter((id) => authored.has(id));
  let index = 0;
  for (const id of authored) {
    if (!blocks.has(id) || shared[index++] !== id) fail('reading-order', id);
  }
  for (const id of blocks.keys()) if (!authored.has(id)) fail('reading-order', id);
}

/** @param {Block | undefined} block @param {Fail} fail */
function indexBindings(block, fail) {
  /** @type {Map<string, Binding>} */
  const fields = new Map();
  if (block?.bindings === undefined) return fields;
  if (!Array.isArray(block.bindings)) {
    fail('invalid-binding', block.id);
    return fields;
  }
  for (const binding of block.bindings) {
    if (!hasId(binding?.field)) fail('invalid-binding', block.id);
    else if (fields.has(binding.field)) fail('invalid-binding', block.id, binding.field);
    else fields.set(binding.field, binding);
  }
  return fields;
}

/**
 * @param {string} id @param {Map<string, Binding> | undefined} expected
 * @param {Map<string, Binding>} actual @param {Fail} fail
 */
function checkBindings(id, expected, actual, fail) {
  for (const [field, binding] of expected ?? []) {
    if (!actual.has(field)) fail('missing-binding', id, field);
    else if (!isDeepStrictEqual(binding, actual.get(field))) fail('altered-binding', id, field);
  }
  for (const field of actual.keys()) {
    if (!expected?.has(field)) fail('unexpected-binding', id, field);
  }
}

/** @param {Block} block @param {Block | undefined} source @param {number} previous @param {Fail} fail */
function checkHeading(block, source, previous, fail) {
  const { id, kind, level, text } = block;
  if (kind !== 'heading') {
    if (source?.kind === 'heading') fail('missing-heading', id);
    return previous;
  }
  if (!hasText(text)) fail('empty-heading', id);
  if (!Number.isInteger(level) || level < 1 || level > 6) {
    fail('invalid-heading-level', id);
    return previous;
  }
  if (level > previous + 1) fail('skipped-heading-level', id);
  return level;
}

/** @param {Box} box @param {number} width @param {string} id @param {Fail} fail */
function checkBox(box, width, id, fail) {
  if (!box || ![box.x, box.y, box.w, box.h, box.content_w, box.content_h].every(Number.isFinite)
    || box.content_w < 0 || box.content_h < 0) {
    fail('incomplete', id);
    return;
  }
  const { x, y, w, h, content_w, content_h } = box;
  if (w <= 0) fail('zero-width', id);
  else if (h <= 0 || x < 0 || y < 0 || x + w > width || content_w > w || content_h > h) {
    fail('clipped-projection', id);
  }
}

/**
 * @param {Projection[]} rows @param {Set<string>} order @param {Map<string, Block>} canonical
 * @param {Map<string, Map<string, Binding>>} bindings @param {string} surface @param {number} width @param {Fail} fail
 */
function checkViewport(rows, order, canonical, bindings, surface, width, fail) {
  const projected = indexBlocks(rows, fail);
  checkOrder(order, projected, fail);
  let previous = 0;
  for (const id of new Set([...projected.keys(), ...order])) {
    const block = projected.get(id);
    checkBindings(id, bindings.get(id), indexBindings(block, fail), fail);
    if (!block) continue;
    const source = canonical.get(id);
    previous = checkHeading(block, source, previous, fail);
    const media = MEDIA.has(source?.kind) || MEDIA.has(block.kind);
    const nativeAlt = surface !== 'tui' && MEDIA.has(block.kind) && hasText(block.alt);
    if (media && source?.decorative !== true && !nativeAlt && !hasText(block.fallback)) {
      fail('missing-alt', id);
    }
    checkBox(block.box, width, id, fail);
  }
}

/**
 * Cross-surface evidence wraps the existing page proof and takes its reading order as the authored baseline.
 * The canonical Web blocks describe the source. Each frame maps a viewport width to observed blocks in reading
 * order. Geometry and content sizes use pixels for Web and Mail, cells for TUI. A fallback records rendered text.
 * Binding rows carry the observed field attachment and, when resolved, its typed JSON value.
 * @param {SurfaceBundle} bundle
 * @returns {{ status: 'pass' | 'fail', surfaces: Record<(typeof SURFACES)[number], Verdict> }}
 */
export function auditSurfaceBundle(bundle) {
  /** @type {Failure[]} */
  const webFailures = [];
  /** @type {Fail} */
  const failWeb = (check, block, field) => {
    webFailures.push({ check, block, ...(field !== undefined && { field }) });
  };
  const order = new Set();
  const authored = bundle?.proof?.reading_order;
  if (!Array.isArray(authored) || !authored.length) failWeb('incomplete', null);
  for (const id of Array.isArray(authored) ? authored : []) {
    if (!hasId(id)) failWeb('incomplete', null);
    else if (order.has(id)) failWeb('reading-order', id);
    else order.add(id);
  }
  const web = bundle?.surfaces?.web;
  const canonical = indexBlocks(web?.blocks, failWeb);
  checkOrder(order, canonical, failWeb);
  const bindings = new Map([...canonical].map(([id, block]) => [id, indexBindings(block, failWeb)]));

  const baselineIncomplete = webFailures.length > 0;
  const proofBoxes = bundle?.proof?.boxes;
  const proofFrames = Object.keys(isRecord(proofBoxes) ? proofBoxes : {}).sort();
  if (!proofFrames.length) failWeb('incomplete', null);
  for (const frame of proofFrames) {
    const widths = proofBoxes[frame];
    const keys = Object.keys(isRecord(widths) ? widths : {}).sort();
    if (!keys.length) webFailures.push({ check: 'incomplete', block: null, frame });
    for (const key of keys) {
      const width = Number(key);
      if (!Number.isSafeInteger(width) || width < 1 || String(width) !== key) {
        webFailures.push({ check: 'incomplete', block: null, frame });
      } else if (!Object.hasOwn(web?.frames?.[frame] ?? {}, key)) {
        webFailures.push({ check: 'incomplete', block: null, frame, width });
      }
    }
  }

  const results = SURFACES.map((surface) => {
    /** @type {Failure[]} */
    const failures = surface === 'web' ? webFailures : [];
    if (surface !== 'web' && baselineIncomplete) failures.push({ check: 'incomplete', block: null });
    const frames = bundle?.surfaces?.[surface]?.frames;
    if (!isRecord(frames) || !Object.keys(frames).length) failures.push({ check: 'incomplete', block: null });
    for (const frame of Object.keys(isRecord(frames) ? frames : {}).sort()) {
      const widths = frames[frame];
      if (!isRecord(widths) || !Object.keys(widths).length) failures.push({ check: 'incomplete', block: null, frame });
      for (const key of Object.keys(isRecord(widths) ? widths : {}).sort()) {
        const width = Number(key);
        if (!Number.isSafeInteger(width) || width < 1 || String(width) !== key) {
          failures.push({ check: 'incomplete', block: null, frame });
          continue;
        }
        checkViewport(widths[key], order, canonical, bindings, surface, width, (check, block, field) => {
          failures.push({ check, block, frame, width, ...(field !== undefined && { field }) });
        });
      }
    }
    /** @type {Verdict} */
    const verdict = { status: failures.length ? 'fail' : 'pass', failures };
    return [surface, verdict];
  });
  const surfaces = /** @type {Record<(typeof SURFACES)[number], Verdict>} */ (Object.fromEntries(results));
  return { status: SURFACES.every((name) => surfaces[name].status === 'pass') ? 'pass' : 'fail', surfaces };
}
