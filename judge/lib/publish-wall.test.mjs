import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judge, loadSnapshot } from '../judge.mjs';
import { checkPublishWall } from './publish-wall.mjs';

const fixture = (name) => new URL(`../mutations/${name}/snapshot.json`, import.meta.url).pathname;
const clean = () => judge(loadSnapshot(fixture('clean')));
const request = (bundle = clean()) => ({ bundle, rev: bundle.rev, docId: bundle.doc_id });

/** @param {unknown} input @param {string} [code] */
function blocked(input, code) {
  const result = checkPublishWall(input);
  assert.equal(result.allowed, false);
  if (code) assert.equal(result.code, code);
  assert.ok(result.reasons.length > 0);
  assert.deepEqual(result.acceptedOverrides, []);
  return result;
}

function accept(bundle, index, accepted_by) {
  const entry = { ...bundle.laws[index], status: 'accepted', accepted_by };
  bundle.laws[index] = entry;
  return entry;
}

test('publishes a clean real proof for the requested document and revision', () => {
  const input = request();
  assert.equal(input.bundle.status, 'pass');
  assert.deepEqual(checkPublishWall(input), {
    allowed: true, code: 'allowed', reasons: [], docId: input.docId, rev: input.rev, acceptedOverrides: [],
  });
  assert.equal(checkPublishWall({ ...input, rev: String(input.rev), actorType: 'human' }).allowed, true);

  const data = (value) => Object.assign(Object.create(null), value);
  assert.equal(checkPublishWall(data({ ...input, bundle: data(input.bundle) })).allowed, true);
});

test('rejects an agent before inspecting the proof, regardless of the name supplied', () => {
  const input = { ...request(), actorType: 'agent', actorName: 'Site owner' };
  blocked(input, 'agent-cannot-publish');
  Object.defineProperty(input, 'bundle', { get: unexpectedRead });
  blocked(input, 'agent-cannot-publish');
  blocked({ ...request(), actorType: 'service' }, 'invalid-input');
});

test('fences the document and revision with own primitive identifiers', () => {
  const input = request();
  for (const edits of [{ rev: 'stale' }, { docId: 'wrong' }, { rev: undefined }, { docId: undefined },
    { rev: { toString: unexpectedRead } }, { docId: { toString: unexpectedRead } }]) {
    blocked({ ...input, ...edits }, 'revision-mismatch');
  }
  for (const key of ['doc_id', 'rev']) {
    const next = request();
    delete next.bundle[key];
    blocked(next, 'revision-mismatch');
  }
});

test('needs five distinct widths with at most one pixel of drift across every measured pair', () => {
  const input = request();
  const { boxes, diffs } = input.bundle;
  diffs[0].changed_px = 1;
  assert.equal(checkPublishWall(input).allowed, true);
  diffs[0].changed_px = 1.01;
  blocked(input, 'parity-failed');
  diffs[0].changed_px = 0;

  const { frame, width } = diffs.pop();
  blocked(input, 'parity-failed');
  const repeated = diffs[0].width;
  boxes[frame][repeated] = boxes[frame][width];
  delete boxes[frame][width];
  diffs.push({ frame, width: repeated, changed_px: 0 });
  blocked(input, 'parity-failed');
  diffs.length = 0;
  blocked(input, 'parity-failed');
});

test('rejects missing, duplicated, and unmeasured pairs even when five other widths remain', () => {
  const input = request();
  const { boxes, diffs } = input.bundle;
  const { frame, width } = diffs[0];
  boxes.extra = { 1600: boxes[frame][width], [width]: boxes[frame][width] };
  blocked(input, 'parity-failed');
  diffs.push({ frame: 'extra', width: 1600, changed_px: 0 }, { frame: 'extra', width, changed_px: 0 });
  assert.equal(checkPublishWall(input).allowed, true);
  diffs.push(diffs[0]);
  blocked(input, 'parity-failed');
  diffs.pop();
  diffs.push({ frame: 'unmeasured', width: 1920, changed_px: 0 });
  blocked(input, 'parity-failed');
});

test('a failed law always blocks, and a failed bundle needs a named human override', () => {
  const input = request(judge(loadSnapshot(fixture('missing-alt'))));
  const { bundle } = input;
  const failed = bundle.laws.findIndex(({ status }) => status === 'fail');
  assert.ok(failed >= 0);
  blocked(input, 'law-failed');
  bundle.status = 'pass';
  blocked(input, 'law-failed');
  bundle.status = 'fail';
  bundle.laws[failed].status = 'pass';
  blocked(input, 'bundle-failed');
  accept(bundle, failed, 'Site owner');
  const result = checkPublishWall({ ...input, actorName: 'Release reviewer', actorType: 'human' });
  assert.equal(result.allowed, true);
  assert.deepEqual(result.acceptedOverrides, [{ id: 'missing-alt', accepted_by: 'Site owner' }]);
  blocked({ ...input, actorType: 'agent' }, 'agent-cannot-publish');
  bundle.diffs[0].changed_px = 2;
  blocked(input, 'parity-failed');
  bundle.diffs[0].changed_px = 0;
  bundle.laws[0].status = 'fail';
  blocked(input, 'law-failed');
});

test('every accepted law needs its own human attribution even on a passing bundle', () => {
  const input = { ...request(), actorName: 'Site owner' };
  for (const name of ['', ' ', '\u200b', 'agent', ' BOT ', 'ai', 'AUTO', 'ｂｏｔ', 'a\u200bgent', 42]) {
    accept(input.bundle, 0, 'Site owner');
    accept(input.bundle, 1, name);
    blocked(input);
  }
  const accepted = accept(input.bundle, 1, 'Release reviewer');
  assert.equal(checkPublishWall(input).acceptedOverrides.length, 2);
  delete accepted.accepted_by;
  blocked(input, 'invalid-acceptance');
});

test('rejects missing schema fields and malformed evidence at every level', () => {
  for (const key of Object.keys(clean())) {
    const input = request();
    delete input.bundle[key];
    blocked(input);
  }
  const tampered = [
    { status: 'accepted' }, { judge_version: '' }, { judged_at: 123 }, { laws: [] },
    { laws: [{ id: 'missing-alt', status: 'pass', measured: NaN, threshold: 0 }] },
    { laws: [{ id: 'missing-alt', status: 'unknown', measured: 0, threshold: 0 }] },
    { laws: [clean().laws[0], clean().laws[0]] }, { boxes: [] }, { boxes: { frame: { 320: [null] } } },
    { outline: [{ level: 1.5, text: 'Heading' }] }, { reading_order: [1] }, { contrast: [{}] },
    { stress: [{ case: 'text', status: 'accepted' }] }, { extra: true },
  ];
  for (const changes of tampered) {
    const input = request();
    blocked({ ...input, bundle: { ...input.bundle, ...changes } }, 'invalid-bundle');
  }
  for (const fields of [{ width: '320' }, { width: 0 }, { width: 320.5 }, { width: Number.MAX_SAFE_INTEGER + 1 },
    { changed_px: NaN }, { changed_px: -1 }, { changed_px: '0' }, { changed_px: Infinity }]) {
    const input = request();
    Object.assign(input.bundle.diffs[0], fields);
    blocked(input, 'invalid-bundle');
  }
});

let reads = 0;
/** @returns {never} */
function unexpectedRead() {
  reads++;
  throw new Error('The publish wall read untrusted code');
}

test('rejects accessors, inherited data, and proxies without invoking them', () => {
  const input = request();
  blocked(Object.defineProperty({ ...input }, 'actorType', { get: unexpectedRead }), 'invalid-input');
  blocked(Object.create({ ...input, actorType: 'agent' }), 'invalid-input');
  blocked({ ...input, bundle: Object.create(input.bundle) }, 'invalid-bundle');
  for (const key of ['judge_version', 'doc_id', 'laws']) {
    const bundle = Object.defineProperty({ ...input.bundle }, key, { get: unexpectedRead });
    blocked({ ...input, bundle });
  }
  for (const [collection, key] of [['laws', 'status'], ['diffs', 'changed_px'], ['contrast', 'fg']]) {
    const next = request();
    Object.defineProperty(next.bundle[collection][0], key, { get: unexpectedRead });
    blocked(next, 'invalid-bundle');
  }
  const laws = clean().laws;
  Object.defineProperty(laws, 0, { get: unexpectedRead });
  blocked({ ...input, bundle: { ...clean(), laws } }, 'invalid-bundle');
  const proxy = new Proxy(clean(), { getPrototypeOf: unexpectedRead, getOwnPropertyDescriptor: unexpectedRead });
  blocked({ ...input, bundle: proxy }, 'invalid-bundle');
  const revoked = Proxy.revocable([], {});
  revoked.revoke();
  blocked({ ...input, bundle: { ...clean(), diffs: revoked.proxy } }, 'invalid-bundle');
  assert.equal(reads, 0);
});

test('rejects sparse arrays and custom array prototypes, including huge declared lengths', () => {
  const input = request();
  const { laws, diffs } = input.bundle;
  for (const key of ['laws', 'diffs', 'reading_order']) {
    const sparse = new Array(0xffffffff);
    sparse[sparse.length - 1] = laws[0];
    blocked({ ...input, bundle: { ...input.bundle, [key]: sparse } }, 'invalid-bundle');
  }
  const custom = Object.setPrototypeOf([...diffs], Object.create(Array.prototype));
  blocked({ ...input, bundle: { ...input.bundle, diffs: custom } }, 'invalid-bundle');
  const hiddenHole = Object.assign(new Array(2), { 0: laws[0], extra: laws[1] });
  blocked({ ...input, bundle: { ...input.bundle, laws: hiddenHole } }, 'invalid-bundle');
});

test('deeply freezes both outcomes without freezing or aliasing the supplied evidence', () => {
  const input = request();
  const acceptance = accept(input.bundle, 0, 'Site owner');
  const allowed = checkPublishWall(input);
  for (const result of [allowed, blocked({ ...input, rev: 'stale' }, 'revision-mismatch')]) {
    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.reasons));
    assert.ok(Object.isFrozen(result.acceptedOverrides));
    assert.ok(result.acceptedOverrides.every(Object.isFrozen));
  }
  assert.equal(Object.isFrozen(acceptance), false);
  acceptance.accepted_by = 'Release reviewer';
  assert.equal(allowed.acceptedOverrides[0].accepted_by, 'Site owner');
});
