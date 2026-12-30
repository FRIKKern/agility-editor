// A changed line can leave a note while more words are being sent. Only its own words may follow the answers.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { changes, escaped, FIRST, PAGES } from '../test-support/letters-below.mjs';
import { later, view } from '../test-support/slow-app.mjs';

const WAIT = 'The page waits for an answer.';
const KEPT = 'Letters are kept, but that did nothing to the words above.';
const STORED = ['Nets!', 'old boats', 'Theirs'];

for (const course of ['close', 'resend', 'several', 'refuse', 'chain']) {
  test(`the words above are unchanged: the note follows the answers (${course})`, async (t) => {
    const me = await escaped(t, PAGES[0][1]);
    const note = me.editor.querySelector('[data-slot=agility-key-note]');
    const shown = () => note.closest('[hidden]') ? '' : note.dataset.said ?? note.textContent;
    const chain = course === 'chain', resend = chain || course === 'resend', several = course === 'several';
    let last = FIRST;
    const heard = [];
    const read = new view.MutationObserver((entries) => {
      for (const entry of entries) for (const line of entry.addedNodes) heard.push(line.textContent);
    });
    read.observe(me.editor.querySelector('[data-slot=agility-said-aloud]'), { childList: true });
    t.after(() => read.disconnect());
    await me.type('xy');
    if (resend || several) { await me.enter(); await me.type('uv'); }
    me.click('nets', 0, 4);
    await me.press('Backspace');
    if (resend || several) me.click(resend ? 'xy' : 'uv', 1);
    else await me.key('Escape');
    equal(me.waiting(), 1);
    if (several) Object.defineProperty(note, 'offsetHeight', { get: () => 100, configurable: true });
    changes(me.editor, 'red nets', 'Theirs');
    await me.answer();
    await later();
    deepEqual(me.texts(), [...STORED, FIRST]);
    if (resend) {
      deepEqual([me.waiting(), note.textContent, shown()], [0, KEPT, KEPT]);
      if (chain) {
        // The app takes one request at a time. A second starts as the first answer arrives.
        const add = (text) => me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: FIRST + text } }, 'Add');
        await later(80);
        me.editor.addEventListener('bp-agility:ops', () => add(' High tide.'), { once: true });
        add(' High');
        await later();
        for (const end of ['', ' High']) {
          deepEqual(me.texts(), [...STORED, FIRST + end]);
          equal(me.waiting(), 1);
          equal(note.textContent, `${WAIT} ${KEPT}`);
          equal(shown(), note.textContent);
          await me.answer();
          await later();
        }
        last += ' High tide.';
        deepEqual([me.waiting(), note.textContent, shown()], [0, KEPT, KEPT]);
      }
      await me.key('Escape');
    }
    equal(me.waiting(), 1);
    equal(note.textContent, `${WAIT} ${KEPT}`);
    if (several) {
      equal(shown(), 'Waiting. Letters kept, words above are unchanged.');
      Reflect.deleteProperty(note, 'offsetHeight');
    } else equal(shown(), note.textContent);
    if (several) {
      me.click('uv');
      await me.press('z');
      await me.key('Escape');
    }
    await later(80); // The live region has read the note.
    if (chain) equal(heard.filter((text) => text.includes(KEPT)).length, 1);
    if (course === 'refuse') await me.no();
    else { await me.answer(); await later(); }
    if (several) {
      deepEqual([me.waiting(), me.texts()], [1, [...STORED, 'xy', 'uv', FIRST]]);
      match(shown(), /Enter splits/); // Advice for the new box has taken the note’s place.
      await me.answer();
      await later();
    }
    equal(me.waiting(), 0);
    if (course === 'refuse') {
      deepEqual(me.boxes(), ['Theirs\nxy']);
      deepEqual(me.texts(), [...STORED, FIRST]);
      match(me.said(), /not saved/);
    } else {
      deepEqual(me.boxes(), []);
      deepEqual(me.texts(), [...STORED, 'xy', ...several ? ['uvz'] : resend ? ['uv'] : [], last]);
    }
    equal(note.textContent, '');
    equal(me.said().includes(WAIT), false);
  });
}
