// Start from a fresh measured page for each change. Expect one named law or a clean pass, with no parity drift.
// The limits come from the page, outline and accessibility contracts. These tests do not measure browser paint.
import { deepEqual, equal } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { accessibility } from '../../feel/checks/accessibility.mjs';
import { judge, loadSnapshot } from '../judge.mjs';

const clean = () => loadSnapshot(new URL('../mutations/clean/snapshot.json', import.meta.url));

function check(edit, expected = '') {
  const page = clean();
  edit(page);
  const result = judge(page);
  equal(result.diffs.length, 5);
  for (const diff of result.diffs) equal(diff.changed_px, 0);
  equal(result.laws.length, 11);
  equal(result.status, expected ? 'fail' : 'pass');
  deepEqual(result.laws.filter(l => l.status !== 'pass'), expected
    ? [{ id: expected, status: 'fail', measured: 1, threshold: 0 }] : []);
}

test('A11Y-1 needs at least one text measurement per block on each surface', () => {
  const path = new URL('../../feel/corpus/A11Y-1/head.json', import.meta.url);
  const law = { threshold: { text: 7, nonText: 3, defects: 0 } };
  for (const surface of ['reader', 'editor']) {
    const record = JSON.parse(readFileSync(path, 'utf8'));
    equal(record.blocks.length, 18);
    const row = record.views[0][surface];
    row.samples = 18;
    deepEqual(accessibility(record, law), []);
    row.samples = 17;
    deepEqual(accessibility(record, law), ['The Allotment Letter 390 light ' + surface + ': missing text samples']);
  }
});

test('clipped-text catches one pixel of excess content on either axis', () => {
  check(p => { p.frames.phone[320].boxes[0].content_w = 289; }, 'clipped-text');
  check(p => { p.frames.phone[320].boxes[0].content_h = 41; }, 'clipped-text');
});

test('touching is allowed and one pixel of unpinned overlap fails', () => {
  const moveCover = y => p => {
    p.frames.phone[320].boxes[1].y = y;
    p.canvas_frames.phone[320].boxes[1].y = y;
  };
  // Title starts at 16 and is 40 high.
  check(moveCover(56));
  check(moveCover(55), 'overlap');
});

test('page contrast uses the large-text floor and honours a higher declared minimum', () => {
  // White on #767676 is about 4.54:1. This pair is marked large in the page snapshot.
  check(p => { p.colors[1].bg = '#767676'; });
  check(p => { p.colors[1].bg = '#767676'; p.colors[1].min = 7; }, 'contrast');
});

test('only an explicitly decorative image may use empty alt text', () => {
  check(p => { p.blocks[1].alt = ''; p.blocks[1].decorative = true; });
  check(p => { p.blocks[1].alt = ''; }, 'missing-alt');
});

test('reading order must include every block and cannot be inferred from a missing list', () => {
  check(p => { p.reading_order = ['title', 'cover', 'intro']; }, 'reading-order');
  check(p => { p.reading_order = undefined; }, 'reading-order');
});

test('a box cannot extend past either side of its section', () => {
  const moveTitle = x => p => {
    p.frames.phone[320].boxes[0].x = x;
    p.canvas_frames.phone[320].boxes[0].x = x;
  };
  // The title is 288px wide in a 320px section.
  check(moveTitle(-1), 'box-outside-section');
  check(moveTitle(33), 'box-outside-section');
});

test('a missing scroll measurement or an invalid heading level leaves proof incomplete', () => {
  check(p => { p.frames.phone[320].scroll_w = undefined; }, 'incomplete');
  check(p => { p.blocks[3].level = 7; }, 'incomplete');
});
