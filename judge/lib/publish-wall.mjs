import { isProxy } from 'node:util/types';

const INVALID_SLOT = Symbol('invalid data slot');
const MIN_WIDTHS = 5;
const MAX_DRIFT_PX = 1;
const RESERVED_ACTORS = new Set(['agent', 'bot', 'ai', 'auto']);

const isObject = (value) => value !== null && typeof value === 'object' && !isProxy(value);
function record(value) {
  if (!isObject(value) || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || prototype === Object.prototype;
}

function own(value, key) {
  const slot = Object.getOwnPropertyDescriptor(value, key);
  if (!slot) return undefined;
  return slot.enumerable && Object.hasOwn(slot, 'value') ? slot.value : INVALID_SLOT;
}

const string = (value) => typeof value === 'string';
const named = (value) => string(value) && value.trim().length > 0;
const identifier = (value) => named(value) || Number.isSafeInteger(value);
const verdict = (value) => value === 'pass' || value === 'fail';
const widthNumber = (value) => Number.isSafeInteger(value) && value > 0;
const nonnegative = (value) => Number.isFinite(value) && value >= 0;

// Validate only data properties, including each nested row in the proof-bundle schema.
const row = (required, optional = {}) => (value) => record(value)
  && Reflect.ownKeys(value).every((key) => Object.hasOwn(required, key) || Object.hasOwn(optional, key))
  && Object.entries(required).every(([key, check]) => check(own(value, key)))
  && Object.entries(optional).every(([key, check]) => !Object.hasOwn(value, key) || check(own(value, key)));

const dictionary = (check) => (value) => record(value)
  && Reflect.ownKeys(value).every((key) => typeof key === 'string' && check(own(value, key)));

function list(check) {
  return (value) => {
    if (!isObject(value) || !Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return false;
    const { length } = value;
    // Count actual keys before walking indexes. A sparse length cannot drive the work.
    if (Reflect.ownKeys(value).length !== length + 1) return false;
    for (let index = 0; index < length; index++) {
      if (!check(own(value, index))) return false;
    }
    return true;
  };
}

const law = row({
  id: named,
  status: (value) => verdict(value) || value === 'accepted',
  measured: Number.isFinite,
  threshold: Number.isFinite,
}, { accepted_by: (value) => string(value) && value.length > 0 });
const box = row({ block: named, x: Number.isFinite, y: Number.isFinite, w: nonnegative, h: nonnegative });
const diff = row({ frame: string, width: widthNumber, changed_px: nonnegative });
const proof = row({
  doc_id: named,
  rev: identifier,
  judge_version: named,
  judged_at: named,
  status: verdict,
  laws: list(law),
  boxes: dictionary(dictionary(list(box))),
  outline: list(row({ level: Number.isInteger, text: string })),
  reading_order: list(string),
  contrast: list(row({ fg: string, bg: string, ratio: Number.isFinite, min: Number.isFinite, where: string })),
  stress: list(row({ case: string, status: verdict })),
  diffs: list(diff),
});

function humanName(value) {
  if (!string(value)) return false;
  const name = value.normalize('NFKC').replace(/[\p{Default_Ignorable_Code_Point}\p{Cc}]/gu, '').trim();
  return name.length > 0 && !RESERVED_ACTORS.has(name.toLowerCase());
}

// The judge emits a diff for each complete frame and width pair. Match the live box inventory as well as the limit.
function completeParity(boxes, diffs) {
  const pending = new Map();
  let remaining = 0;
  for (const frame of Object.keys(boxes)) {
    const measurements = own(boxes, frame);
    const widths = new Set(Object.keys(measurements));
    if (widths.size === 0) return false;
    for (const key of widths) {
      const measured = own(measurements, key);
      if (!measured.length || new Set(measured.map((entry) => own(entry, 'block'))).size !== measured.length) {
        return false;
      }
    }
    pending.set(frame, widths);
    remaining += widths.size;
  }

  const widths = new Set();
  for (const entry of diffs) {
    const width = own(entry, 'width');
    if (own(entry, 'changed_px') > MAX_DRIFT_PX || !pending.get(own(entry, 'frame'))?.delete(String(width))) {
      return false;
    }
    widths.add(width);
    remaining--;
  }
  return remaining === 0 && widths.size >= MIN_WIDTHS;
}

/** @typedef {Readonly<{ id: string, accepted_by: string }>} AcceptedOverride */

/** Check the proof for the requested revision. The caller supplies the actor type, which defaults to human.
 * An optional actorName has no effect on approval. Each override carries its own acceptance record.
 * @param {unknown} input
 */
export function checkPublishWall(input) {
  const plain = record(input);
  const actorType = plain ? own(input, 'actorType') : INVALID_SLOT;
  const docId = plain ? own(input, 'docId') : undefined;
  const rev = plain ? own(input, 'rev') : undefined;
  /** @param {string} code @param {string} [reason] @param {AcceptedOverride[]} [acceptedOverrides] */
  const result = (code, reason, acceptedOverrides = []) => Object.freeze({
    allowed: reason === undefined,
    code,
    reasons: Object.freeze(reason === undefined ? [] : [reason]),
    rev: identifier(rev) ? rev : undefined,
    docId: identifier(docId) ? docId : undefined,
    acceptedOverrides: Object.freeze(acceptedOverrides),
  });

  if (actorType === 'agent') return result('agent-cannot-publish', 'Only a human can publish.');
  if (!plain || (actorType !== undefined && actorType !== 'human')) {
    return result('invalid-input', 'Supply a publish request with a human actor.');
  }

  const bundle = own(input, 'bundle');
  if (!record(bundle)) return result('invalid-bundle', 'Supply a page proof bundle.');
  const proofDocId = own(bundle, 'doc_id');
  const proofRev = own(bundle, 'rev');
  if (!identifier(docId) || !identifier(rev) || !named(proofDocId) || !identifier(proofRev)
    || String(proofDocId) !== String(docId) || String(proofRev) !== String(rev)) {
    return result('revision-mismatch', 'The proof must cover the requested document and revision.');
  }
  if (!proof(bundle) || own(bundle, 'laws').length === 0) {
    return result('invalid-bundle', 'The proof bundle is malformed or has no law results.');
  }

  /** @type {AcceptedOverride[]} */ const overrides = [];
  const seen = new Set();
  for (const entry of own(bundle, 'laws')) {
    const id = own(entry, 'id');
    const status = own(entry, 'status');
    if (seen.has(id)) return result('invalid-bundle', 'The proof repeats a law result.');
    seen.add(id);
    if (status === 'fail') return result('law-failed', 'A law failed.');
    if (status === 'accepted') {
      const accepted_by = own(entry, 'accepted_by');
      if (!humanName(accepted_by)) return result('invalid-acceptance', 'An accepted law must name a human.');
      overrides.push(Object.freeze({ id, accepted_by }));
    }
  }

  if (own(bundle, 'status') === 'fail' && overrides.length === 0) {
    return result('bundle-failed', 'The proof failed without a human-accepted law.');
  }
  if (!completeParity(own(bundle, 'boxes'), own(bundle, 'diffs'))) {
    return result('parity-failed', 'The proof needs complete parity at five or more widths within one pixel.');
  }
  return result('allowed', undefined, overrides);
}
