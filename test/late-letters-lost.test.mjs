// Letters written while an app takes its time to answer, in the bar together with lost words (lost-words-seen.test).
// Late letters that have nowhere to go are lost words too, and what a key didn't do is said beside those.
import { deepEqual, doesNotMatch, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { sayKey, sayLost } from '../src/element/key-note.js';
import { later, slow } from '../test-support/slow-app.mjs';

/** What an eye meets in the bar. @param {any} editor @returns {string[]} */
const seen = (editor) => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')]
  .filter((/** @type {HTMLElement} */ each) => !each.closest('[hidden]'))
  .map((/** @type {HTMLElement} */ each) => each.textContent.trim()).filter(Boolean);
const FILLED = /^Not written: “New”\. The text is filled from a field\. See Details\./;

test('letters whose text can’t be opened after the answer stand until they are read, and a hint waits', async (t) => {
  const me = await slow(t, [{ id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' },
    { id: 'p1', type: 'paragraph', text: 'From a field', binding: { field: 'intro', mode: 'text' } }]);
  await me.open('h1');
  await me.type('!');
  // From the middle of the title Enter goes on to the paragraph itself.
  me.box().setSelectionRange(4, 4);
  await me.key('Enter');
  await me.type('New');
  await me.all();
  await later(60);
  deepEqual(me.texts()[0], 'Lamp notes!');
  ok(seen(me.editor).some((each) => FILLED.test(each)), seen(me.editor).join(' | '));
  doesNotMatch(seen(me.editor).join(' '), /is gone/, 'it is there');
  sayKey(me.canvas, 'A hint about something else.');
  await later(60);
  ok(seen(me.editor).some((each) => FILLED.test(each)), 'the next thing said doesn’t cover it');
  ok(!seen(me.editor).some((each) => /A hint/.test(each)), 'the hint waits');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 9000 });
  sayKey(me.canvas, 'A newer answer.');
  await later(60);
  deepEqual(seen(me.editor).filter((each) => /Not written|newer/.test(each)), ['A newer answer.']);
});

test('while words are lost, a letter that did nothing to the words on their way is told beside them', async (t) => {
  const me = await slow(t);
  await me.open('p1');
  await me.type('!');
  await me.key('Enter');
  sayLost(me.canvas, 'Not written: “xy”. The text it was for is gone.', { short: 'Not written: “xy”.' });
  await later(60);
  me.box().setSelectionRange(2, 5);
  await me.key('x');
  await later(60);
  const now = seen(me.editor).join(' | ');
  match(now, /Not written: “xy”/);
  match(now, /did nothing to the words above/);
  await me.all();
});
