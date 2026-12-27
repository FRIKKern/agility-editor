// A slow line, and somebody else's page that is much bigger than the author's: it is read all the same, so the page
// says that it changed somewhere else, with Load and Copy. No answer is waited for longer than the biggest page the
// server takes needs (docs/TEXT-OWNER.md, rule 7). Whole, and without a browser.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { LIMIT } from '../src/chrome/standalone-request.js';
import { MAX_DRAFT_BYTES } from '../src/model/draft-size.js';
import { ownPage, settled } from '../test-support/own-page.mjs';

const CONFLICT = 'This page changed somewhere else, so your last edit wasn’t saved. Load the newer version'
  + 'Copy my edit';
/** 1 MiB at a second for each 10,000 letters. */
const MOST = MAX_DRAFT_BYTES / 10, THEIRS = 'z'.repeat(900000);

/** A small page, and then a big one of somebody else's. The clock is the test's. @param {any} t */
async function open(t) {
  const p = await ownPage(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  p.s.theirs(THEIRS);
  await p.write('p1', ' mine');
  const wait = async (/** @type {number} */ ms) => { t.mock.timers.tick(ms); await settled(); };
  return { ...p, wait };
}

test('somebody else’s big page takes long to read: it is a conflict, with Load and Copy', async (t) => {
  const p = await open(t);
  await p.s.answer();
  equal(p.s.asked.at(-1), 'GET /api/draft');
  // 900 kB at 9 kB/s.
  await p.wait(100000);
  equal(p.s.waiting(), 1);
  await p.s.answer();
  equal(p.line(), CONFLICT);
  deepEqual([p.asks(), p.words()[1]], [true, 'Another paragraph mine']);
  equal(p.stored()[0], THEIRS, 'and nothing is written over it');
});

test('a read that hangs after a refusal still ends, with Retry save', async (t) => {
  const p = await open(t);
  await p.s.answer();
  await p.wait(MOST - 1000);
  equal(p.line(), 'Saving…');
  await p.wait(1000);
  ok(/^Draft not saved\. Your edits are still here\..*\[Retry save\]$/.test(p.line()), p.line());
  await p.press(p.byId('retry-save'));
  await p.s.settle();
  equal(p.line(), CONFLICT, 'and it is known again then');
});

test('Load in a conflict gives up in time, however much is unsaved', async (t) => {
  const p = await open(t);
  await p.s.settle();
  equal(p.line(), CONFLICT);
  p.editor.apply({ op: 'patch-block', id: 'p1', patch: { text: 'y'.repeat(2000000) } });
  await settled();
  await p.press(p.byId('load-newer'));
  await p.say('load');
  equal(p.editor.getAttribute('draft-saving'), 'load');
  await p.wait(MOST);
  equal(p.editor.hasAttribute('draft-saving'), false, 'the author can write again');
  ok(p.byId('draft-error').textContent.startsWith('Could not load the newer version. The page is unchanged.'));
  equal(p.words()[1].length, 2000000);
});

test('a small page still gets half a minute to be sent', async (t) => {
  const p = await open(t);
  await p.wait(LIMIT + 1000);
  ok(p.line().endsWith('[Retry save]'), p.line());
});
