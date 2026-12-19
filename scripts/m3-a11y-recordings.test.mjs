import { deepEqual, equal, match, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { richLetterSection } from '../test-support/rich-letter-page.mjs';
import { auditUniversalA11y } from '../src/core/a11y-audit.js';
import { corpus, grade, law, read } from './lib/m3-accessibility.mjs';

test('A11Y-1 holds on all three recordings and catches the planted newsletter heading', () => {
  equal(law.check, 'accessibility');
  deepEqual(law.threshold, { text: 7, nonText: 3, defects: 0 });
  const documents = corpus();
  equal(documents.length, 3);
  for (const { blocks } of documents) {
    const record = read('corpus/A11Y-1/' + blocks[0].id + '.json');
    equal(record.page, blocks[0].heading);
    deepEqual(record.blocks, blocks.map((b) => b.id));
    for (const { reader, editor } of record.views) {
      deepEqual(reader.levels, blocks.filter((b) => b.type === 'heading').map((b) => b.level));
      deepEqual(reader.controls, blocks.filter((b) => b.type === 'action').map((b) => b.label));
      const alt = blocks.filter((b) => ['image', 'figure'].includes(b.type)).map((b) => b.decorative ? '' : b.alt);
      deepEqual(reader.alt, alt);
      deepEqual(editor.alt, alt);
    }
    deepEqual(grade(record), []);
  }
  throws(() => grade({ views: [] }), /no page/);
  const plant = read('plants/A11Y-1.json');
  deepEqual(grade(plant), ['The Allotment Letter 390 light reader: skipped heading level']);
  delete plant.expect;
  plant.views[0].reader.levels[1] = 2;
  deepEqual(plant, read('corpus/A11Y-1/head.json'));
});

test('A11Y-1 rejects inaccessible controls, missing alt and contrast just below the law', () => {
  const failures = (change) => {
    const recording = read('corpus/A11Y-1/head.json');
    change(recording.views[0].editor);
    return grade(recording).join();
  };
  for (const key of ['text', 'boundary', 'focus']) {
    match(failures((row) => { row[key] = key === 'text' ? 6.999 : 2.999; }), new RegExp(key + ' contrast'));
  }
  match(failures((row) => { row.controls[0] = ''; }), /unnamed/);
  match(failures((row) => { row.operated.pop(); }), /keyboard/);
  match(failures((row) => { row.alt[0] = null; }), /missing image alt/);
});

test('the stored newsletter flags its undescribed picture and an empty document cannot pass', () => {
  const issues = (doc) => auditUniversalA11y(doc, { requireH1: true }).issues.map((i) => [i.blockId, i.code]);
  deepEqual(issues(richLetterSection()), [['pic', 'missing-alt']]);
  deepEqual(issues({ blocks: [] }), [[null, 'invalid-blocks'], [null, 'missing-h1']]);
});
