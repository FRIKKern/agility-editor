// The gate consumes JSON evidence for one authored revision. Captures report what was emitted at each viewport.
// Source inventories anchor both stages, so agreement among projections cannot hide a shared omission.
const VIEWPORTS = {
  web: ['1280', '768', '360'],
  email: ['600', '375'],
  tui: ['80x24', '100x32', '160x48'],
};
const GMAIL_LIMIT_BYTES = 102_400;
const FIELD_SEGMENT = /^[A-Za-z_][\w-]*$/;
const UNSAFE_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

/** @typedef {{ blockId: string, field: string }} FieldRef */
/** @typedef {{ blockId: string, path: string }} MediaRef */
/** @typedef {{ doc_id: string, rev: string | number }} Revision */
/** @typedef {Revision & { reading_order: string[], fields: FieldRef[], media: MediaRef[] }} Source */
/** @typedef {Revision & { reading_order: string[], fields: FieldRef[],
 *   media: (MediaRef & { alt?: string, fallback?: string })[],
 *   compatibility?: { gmail_bytes: number, outlook_mso_wrap: boolean, apple_mail_dark_tokens: boolean,
 *     safe_stack: boolean },
 *   frame?: { line_cells: number[] }, taste?: { decision: string, issues: unknown[] }
 * }} Capture */
/** @typedef {Record<keyof typeof VIEWPORTS, Record<string, Capture>>} Stage */
/** @typedef {{ source: Source, stage1: Stage, stage2: Stage }} Tier1Evidence */
/** @typedef {{ code: string, path: string, blockId?: string, field?: string, mediaPath?: string,
 *   measured?: number, limit?: number }} Failure */
/** @typedef {(code: string, path: string, details?: Omit<Failure, 'code' | 'path'>) => void} Report */

const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const own = (value, key) => record(value) ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
const visible = (value) => typeof value === 'string' && /[^\s\p{Default_Ignorable_Code_Point}\p{Cc}]/u.test(value);
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const fieldPath = (value) => typeof value === 'string' && value.split('.').every((part) =>
  FIELD_SEGMENT.test(part) && !UNSAFE_SEGMENTS.has(part));

function readingOrder(value) {
  if (!Array.isArray(value) || !value.length) return null;
  const ids = new Set();
  for (const id of value) {
    if (!visible(id) || ids.has(id)) return null;
    ids.add(id);
  }
  return ids;
}

/** @param {unknown} rows @param {'field' | 'path'} member @param {Set<string> | null} blocks
 * @param {string} path @param {Report} report
 */
function inventory(rows, member, blocks, path, report) {
  const fields = member === 'field';
  const entries = new Map();
  if (!Array.isArray(rows)) {
    report('missing-inventory', path);
    return null;
  }
  for (const [index, row] of rows.entries()) {
    const at = `${path}[${index}]`;
    const blockId = own(row, 'blockId');
    const value = own(row, member);
    if (!visible(blockId) || (blocks && !blocks.has(blockId)) || !(fields ? fieldPath(value) : visible(value))) {
      report(fields ? 'invalid-binding' : 'invalid-media', at);
      continue;
    }
    const key = JSON.stringify([blockId, value]);
    const details = { blockId, ...(fields ? { field: value } : { mediaPath: value }) };
    if (entries.has(key)) report(fields ? 'duplicate-binding' : 'duplicate-media', at, details);
    else entries.set(key, { at, details, row });
  }
  return entries;
}

function coverage(expected, actual, label, path, report) {
  if (!expected || !actual) return;
  for (const [key, { details }] of expected) {
    if (!actual.has(key)) report(`missing-${label}`, path, details);
  }
  for (const [key, { at, details }] of actual) {
    if (!expected.has(key)) report(`unexpected-${label}`, at, details);
  }
}

/** @param {unknown} source @param {Report} report */
function sourceEvidence(source, report) {
  const docId = own(source, 'doc_id');
  const rev = own(source, 'rev');
  const identified = visible(docId) && (count(rev) || visible(rev));
  if (!identified) report('invalid-revision', 'source');
  const order = readingOrder(own(source, 'reading_order'));
  if (!order) report('invalid-reading-order', 'source.reading_order');
  return {
    docId, rev, identified, order,
    fields: inventory(own(source, 'fields'), 'field', order, 'source.fields', report),
    media: inventory(own(source, 'media'), 'path', order, 'source.media', report),
  };
}

/** @param {unknown} capture @param {ReturnType<typeof sourceEvidence>} source @param {string} surface
 * @param {string} path @param {Report} report
 */
function checkContent(capture, source, surface, path, report) {
  if (source.identified && (own(capture, 'doc_id') !== source.docId || own(capture, 'rev') !== source.rev)) {
    report('revision-mismatch', path);
  }
  const order = readingOrder(own(capture, 'reading_order'));
  if (!order) report('invalid-reading-order', `${path}.reading_order`);
  else if (source.order) {
    const expected = [...source.order];
    if (order.size !== expected.length || [...order].some((id, index) => id !== expected[index])) {
      report('reading-order-mismatch', `${path}.reading_order`);
    }
  }
  const fields = inventory(own(capture, 'fields'), 'field', order, `${path}.fields`, report);
  coverage(source.fields, fields, 'binding', `${path}.fields`, report);
  const media = inventory(own(capture, 'media'), 'path', order, `${path}.media`, report);
  coverage(source.media, media, 'media', `${path}.media`, report);
  for (const { at, details, row } of media?.values() ?? []) {
    const alt = visible(own(row, 'alt'));
    const fallback = visible(own(row, 'fallback'));
    if (!fallback && (surface === 'tui' || !alt)) report('missing-alt-fallback', at, details);
  }
}

/** @param {unknown} compatibility @param {string} path @param {Report} report */
function checkEmail(compatibility, path, report) {
  const bytes = own(compatibility, 'gmail_bytes');
  if (!count(bytes) || bytes === 0) report('invalid-gmail-size', `${path}.gmail_bytes`);
  else if (bytes > GMAIL_LIMIT_BYTES) {
    report('gmail-clip', `${path}.gmail_bytes`, { measured: bytes, limit: GMAIL_LIMIT_BYTES });
  }
  for (const [key, code] of [
    ['outlook_mso_wrap', 'outlook-mso-wrap'],
    ['apple_mail_dark_tokens', 'apple-mail-dark-tokens'],
    ['safe_stack', 'mail-safe-stack'],
  ]) {
    if (own(compatibility, key) !== true) report(code, `${path}.${key}`);
  }
}

/** @param {unknown} frame @param {string} viewport @param {string} path @param {Report} report */
function checkTui(frame, viewport, path, report) {
  const [cols, rows] = viewport.split('x').map(Number);
  const lines = own(frame, 'line_cells');
  if (!Array.isArray(lines) || !lines.length) {
    report('invalid-frame', path);
    return;
  }
  if (lines.length > rows) report('frame-row-budget', path, { measured: lines.length, limit: rows });
  let hasCells = false;
  for (const [index, cells] of lines.entries()) {
    const at = `${path}[${index}]`;
    if (!count(cells)) report('invalid-frame-line', at);
    else if (cells > cols) report('frame-column-budget', at, { measured: cells, limit: cols });
    hasCells ||= count(cells) && cells > 0;
  }
  if (!hasCells) report('empty-frame', path);
}

/** @param {unknown} map @param {string[]} keys @param {string} path @param {Report} report */
function checkKeys(map, keys, path, report) {
  if (!record(map)) return;
  for (const key of Object.keys(map).sort()) {
    if (!keys.includes(key)) report('unexpected-evidence', `${path}[${JSON.stringify(key)}]`);
  }
}

/**
 * Grade both stages against the same source. The stage maps are keyed first by surface and then by viewport.
 * Field refs use the exact doc-relative path. Media paths identify source slots, including multiple slots per block.
 * Only the Web and Email captures can satisfy media coverage with native alt alone. TUI records displayed fallback.
 * TUI line widths are measured in terminal cells before clipping. Email records UTF-8 bytes and explicit audit flags.
 * Stage 2 needs a passing taste comparison at every viewport. A Stage 1 pass alone cannot clear the release gate.
 * @param {unknown} bundle Tier1Evidence in JSON form.
 * @returns {{ status: 'pass' | 'fail', failures: Failure[] }}
 */
export function verifyTier1Gate(bundle) {
  /** @type {Failure[]} */
  const failures = [];
  /** @type {Report} */
  const report = (code, path, details) => { failures.push({ code, path, ...details }); };
  const source = sourceEvidence(own(bundle, 'source'), report);
  for (const stage of ['stage1', 'stage2']) {
    const evidence = own(bundle, stage);
    checkKeys(evidence, Object.keys(VIEWPORTS), stage, report);
    for (const [surface, viewports] of Object.entries(VIEWPORTS)) {
      const captures = own(evidence, surface);
      checkKeys(captures, viewports, `${stage}.${surface}`, report);
      for (const viewport of viewports) {
        const path = `${stage}.${surface}.${viewport}`;
        const capture = own(captures, viewport);
        if (!record(capture)) {
          report('missing-capture', path);
          continue;
        }
        checkContent(capture, source, surface, path, report);
        if (surface === 'email') checkEmail(own(capture, 'compatibility'), `${path}.compatibility`, report);
        if (surface === 'tui') checkTui(own(capture, 'frame'), viewport, `${path}.frame.line_cells`, report);
        if (stage === 'stage2') {
          const taste = own(capture, 'taste');
          const issues = own(taste, 'issues');
          if (own(taste, 'decision') !== 'use-stage-2' || !Array.isArray(issues) || issues.length !== 0) {
            report('taste-review', `${path}.taste`);
          }
        }
      }
    }
  }
  return { status: failures.length ? 'fail' : 'pass', failures };
}
