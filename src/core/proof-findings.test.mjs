import { deepEqual, equal, ok } from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { judge, LAWS, loadSnapshot } from '../../judge/judge.mjs';
import { proofFindings } from './proof-findings.js';

const MUTATIONS = new URL('../../judge/mutations/', import.meta.url);
const snapshot = (name) => loadSnapshot(new URL(`${name}/snapshot.json`, MUTATIONS).pathname);
/** Laws the judge can fail with no block to name. */
const PAGE_LAWS = new Set(['incomplete']);

test('a clean snapshot has no named findings', () => {
  deepEqual(proofFindings(snapshot('clean')), []);
});

test('each seeded fault is named on a block, under the one law the judge fails', () => {
  const names = readdirSync(MUTATIONS).filter((name) => name !== 'clean');
  deepEqual(names.toSorted(), LAWS.toSorted(), 'every law has a seeded fault');
  for (const name of names) {
    const measured = snapshot(name);
    const failed = judge(measured).laws.filter(({ status }) => status === 'fail').map(({ id }) => id);
    deepEqual(failed, [name], name);
    const found = proofFindings(measured);
    if (PAGE_LAWS.has(name)) {
      deepEqual(found, [], `${name} has no block to name`);
      continue;
    }
    ok(found.length, `${name} names a finding`);
    deepEqual([...new Set(found.map(({ law }) => law))], [name], name);
    if (name !== 'horizontal-scroll') ok(found.every(({ blockId }) => blockId), `${name} names its block`);
  }
});

test('a finding keeps the facts its sentence needs', () => {
  const [skip] = proofFindings(snapshot('skipped-heading-level'));
  deepEqual(skip, { law: 'skipped-heading-level', blockId: 'more', widths: [], level: 3, previous: 1 });
  const [overlap] = proofFindings(snapshot('overlap'));
  deepEqual(overlap, { law: 'overlap', blockId: 'title', widths: [320], other: 'cover' });
  const [contrast] = proofFindings(snapshot('contrast'));
  equal(contrast.law, 'contrast');
  ok(contrast.ratio < contrast.min, JSON.stringify(contrast));
});

test('a page that scrolls sideways names the box past the edge, else the page', () => {
  const measured = snapshot('clean');
  measured.frames.phone['320'].scroll_w = 400;
  deepEqual(proofFindings(measured), [{ law: 'horizontal-scroll', widths: [320] }]);
  measured.frames.phone['320'].boxes[2].w = 380;
  const found = proofFindings(measured).filter(({ law }) => law === 'horizontal-scroll');
  deepEqual(found, [{ law: 'horizontal-scroll', blockId: 'intro', widths: [320] }]);
});

test('a finding seen at several widths is one finding with each width once', () => {
  const measured = snapshot('clean');
  for (const [frame, width] of [['phone', '320'], ['phone', '480'], ['desktop', '1280']]) {
    const box = measured.frames[frame][width].boxes[2];
    box.content_h = box.h + 10;
  }
  deepEqual(proofFindings(measured), [{ law: 'clipped-text', blockId: 'intro', widths: [320, 480, 1280] }]);
});

test('no snapshot reads as no findings', () => {
  deepEqual(proofFindings(undefined).filter(({ law }) => law !== 'horizontal-scroll'), []);
});
