// Undo reset is stored, its answer is lost, and the restored page is one the editor can't read (over 250,000 reads).
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { readStoredSection } from '../src/model/migrate-section.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { ownPage } from '../test-support/own-page.mjs';

const padded = n => {
  const section = structuredClone(initialPage().sections[0]);
  section.blocks[1].pad = Array(n).fill(0);
  return section;
};
const fault = section => readStoredSection(section).fault;
/** The longest list the editor still reads: one more key is too much. */
function brim() {
  let low = 0, high = 250000;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fault(padded(mid))) high = mid - 1; else low = mid;
  }
  return low;
}

for (const how of ['', 'after']) {
  test(`Undo reset ${how ? 'with a lost answer' : 'answered'}: the next letter never stores the reset page over the words`, async t => {
    const n = brim();
    const p = await ownPage(t, padded(n));
    ok(p.editor.section, p.line());
    await p.write('h1', ' mine');
    await p.s.settle();
    p.editor.apply({ op: 'insert-after', afterId: 'p1', block: { id: 'p2', type: 'paragraph', text: 'Added' } });
    await p.s.settle();
    deepEqual(p.stored(), ['Draft mine', 'Another paragraph', 'Added']);
    ok(fault(p.s.page.section), 'the kept page is over the limit');
    await p.reset();
    await p.s.settle();
    deepEqual(p.stored(), ['Draft', 'Another paragraph']);
    await p.press(p.undoButton());
    if (p.question()) await p.say('undo');
    equal(p.s.waiting(), 1);
    await p.s.answer(how);
    deepEqual(p.stored(), ['Draft mine', 'Another paragraph', 'Added'], 'the server has the words back');
    await p.write('p1', ' new');
    await p.s.settle();
    deepEqual(p.stored(), ['Draft mine', 'Another paragraph', 'Added']);
    match(p.line(), /can’t read.*Load the newer version/);
    equal(p.editor.getAttribute('draft-unsaved'), 'conflict');
    ok(p.asks());
    const count = p.s.asked.length;
    await p.write('p1', ' more');
    await p.s.settle();
    equal(p.s.asked.length, count, 'saving has stopped');
  });
}
