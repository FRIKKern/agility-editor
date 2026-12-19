import { deepEqual, equal, match, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { richLetterSection } from '../test-support/rich-letter-page.mjs';
import { auditUniversalA11y } from '../src/core/a11y-audit.js';
import { pixelContrast, stripes } from './lib/m3-focus.mjs';
import { cornerPaint } from './lib/m3-paint.mjs';
import { corpus, grade, headingEdits, keyOf, law, read } from './lib/m3-accessibility.mjs';

test('A11Y-1 holds on all four recordings and catches the planted newsletter heading', () => {
  equal(law.check, 'accessibility');
  deepEqual(law.threshold, { text: 7, nonText: 3, defects: 0 });
  const documents = corpus();
  equal(documents.length, 4);
  for (const { blocks } of documents) {
    const record = read('corpus/A11Y-1/' + keyOf(blocks) + '.json');
    equal(record.key, keyOf(blocks));
    equal(record.page, blocks[0].heading);
    deepEqual(record.blocks, blocks.map((b) => b.id));
    for (const { reader, editor } of record.views) {
      deepEqual(reader.levels, blocks.filter((b) => b.type === 'heading').map((b) => b.level));
      deepEqual(reader.controls, blocks.filter((b) => ['action', 'form'].includes(b.type))
        .map((b) => b.type === 'form' ? b.submit.label : b.label));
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

test('A11Y-1: both Chrome serializations of the select corners grade, a covering layer does not', () => {
  const style = {
    backgroundImage: Array(16).fill('linear-gradient(rgb(10, 10, 10) 0px, rgb(10, 10, 10) 0px)').join(', '),
    backgroundRepeat: 'no-repeat', backgroundSize: Array(4).fill('1px 1px, 2px 1px, 1px 2px, 1px 1px').join(', ') };
  equal(cornerPaint(style), true);
  style.backgroundRepeat = Array(16).fill('no-repeat').join(', ');
  equal(cornerPaint(style), true);
  equal(cornerPaint({ ...style, backgroundSize: style.backgroundSize.replace('1px', '100%') }), false);
  equal(cornerPaint({ ...style, backgroundRepeat: 'repeat' }), false);
});

test('A11Y-1: contrasting colours with zero spread or no painted ring cannot pass', () => {
  const shadow = 'rgb(255, 255, 255) 0px 0px 0px 2px, rgb(10, 10, 10) 0px 0px 0px 4px';
  const style = { shadow, border: 0, width: 0, offset: 0, outline: 'transparent' };
  throws(() => stripes({ ...style, shadow: shadow.replace(/[24]px/g, '0px') }), /no visible/);
  const scan = Array.from({ length: 5 }, () => Array(16).fill([255, 255, 255]));
  equal(pixelContrast(scan, stripes(style)), 0);
  for (const line of scan) line[5] = [10, 10, 10];
  equal(pixelContrast(scan, stripes(style)) >= 3, true);
});

test('A11Y-1: operating the paragraph twice cannot cover an unreachable quote Text field', () => {
  const record = read('corpus/A11Y-1/head.json');
  const { controls, operated } = record.views[0].editor;
  const text = operated.filter((i) => controls[i] === 'Text');
  equal(text.length, 2);
  operated[operated.indexOf(text[1])] = text[0];
  match(grade(record).join(), /incomplete keyboard walk/);
});

test('A11Y-1: loss of a real form value, preview note or bound inspector contrast fails', () => {
  for (const [surface, key] of [['reader', 'value'], ['reader', 'note'], ['editor', 'bound']]) {
    const record = read('corpus/A11Y-1/rsvp.json');
    record.views[0][surface][key] = 5.49;
    match(grade(record).join(), new RegExp(key + ' contrast below 7'));
  }
});

test('each view includes the open menus, selector options, Layout fields and Check page results', () => {
  for (const key of ['h1', 'head', 'p-title', 'rsvp']) {
    const record = read('corpus/A11Y-1/' + key + '.json');
    for (const { look, editor } of record.views) {
      const names = editor.operated.map((i) => editor.controls[i]);
      const required = ['Reset', 'Filter blocks', 'Add Form group', 'Option: Empty values', 'Option: Long text',
        'Layout', 'Row', 'Column', 'Row span', 'Column span', 'Check page'];
      if (key === 'rsvp') required.push('Option: Summary', 'Show document field', 'Submit label');
      if (key === 'head') required.push('Show The Allotment Letter on the Web canvas');
      else equal(names.filter((name) => name === 'Publish request').length, 2, key + ' ' + look);
      for (const name of required) equal(names.includes(name), true, [key, look, name].join(' '));
    }
  }
});

test('a selected block without its separate keyboard outline fails even with both selection shadows', () => {
  const shadow = 'rgb(10, 10, 10) 0px 0px 0px 2px inset, rgb(255, 255, 255) 0px 0px 0px 4px inset';
  const style = { selected: true, shadow, border: 1, width: 2, offset: -6, outline: 'rgb(10, 10, 10)' };
  deepEqual(stripes(style)[0], [5, [10, 10, 10]]);
  throws(() => stripes({ ...style, width: 0 }), /separate block focus/);
  throws(() => stripes({ ...style, outline: 'rgba(0, 0, 0, 0)' }), /separate block focus/);
});

test('each preview, proof focus, Reset dialog and width change must leave evidence', () => {
  for (const key of ['preheader', 'inbox', 'mail', 'terminal', 'proof']) {
    const record = read('corpus/A11Y-1/head.json');
    record.views[0].editor[key] = key === 'proof' ? 2.999 : 6.999;
    match(grade(record).join(), new RegExp(key + ' contrast below'));
  }
  for (const name of ['Details', 'Cancel', 'Full-size email content', 'Next block', 'View HTML source']) {
    const record = read('corpus/A11Y-1/head.json');
    const editor = record.views[0].editor;
    editor.controls[editor.controls.indexOf(name)] = 'unrelated';
    match(grade(record).join(), new RegExp('missing keyboard operation ' + name));
  }
  const record = read('corpus/A11Y-1/rsvp.json');
  const row = record.views[0].editor;
  row.controls[row.controls.indexOf('Undo')] = 'unrelated';
  match(grade(record).join(), /no history operations/);
  row.sliders--;
  match(grade(record).join(), /missing slider operations/);
});

test('a fresh Welcome walk needs separate readings for the validation error and inline focus', () => {
  headingEdits({ validation: 7, inlineFocus: 3 });
  for (const validation of [undefined, 6.58, 6.43]) {
    throws(() => headingEdits({ validation, inlineFocus: 3 }), /Heading error contrast/);
  }
  for (const inlineFocus of [undefined, 0, 2.999]) {
    throws(() => headingEdits({ validation: 7, inlineFocus }), /inline focus contrast/);
  }
});
