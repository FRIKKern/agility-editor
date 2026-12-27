// Check page's answer in a long article, in headless Chrome at 390, 768 and 1440 px and at 200 % text. The author stays
// where they are, who waits as well as who reads or writes: the bar says how it went, once, also over an open text's
// hint and what the check found, and Check page in the header leads to the result, in its place and with its size. With
// AGILITY_EVIDENCE_DIR set it saves check-done-<what>-….png there.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { answerOf, article, STATE, WORD } from '../test-support/check-done-page.mjs';
import { query, until } from '../test-support/look-tab.mjs';
import { prove } from './dev.mjs';
import { findChrome } from './lib/chrome.mjs';
import { CHECK } from './lib/keyboard-journey.mjs';

const PUBLISH = '.top ui-button[aria-label="Publish request"] [data-slot=button]';
const HIGH = `document.querySelector('.top').offsetHeight`;

for (const width of [390, 768, 1440]) for (const text of [16, 32]) {
  test(`at ${width} ${text} px Show result has Check page's place and size, and is gone once the result is seen`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    /** @type {'pass' | 'fails'} */ let what = 'pass';
    const { evaluate, start, answered, wheel, write, still, shot } = await article(t, width, 'light', text,
      async (/** @type {string} */ _origin, /** @type {any} */ draft) => answerOf(what, draft));
    const before = await start(), high = await evaluate(HIGH);
    await wheel(40);
    const after = await answered();
    console.log(`SIZE ${width} ${text} ${JSON.stringify([before, after])}`);
    equal(before.label, 'Check page');
    equal(after.label, 'Show result');
    deepEqual([after.check, after.more], [before.check, before.more], 'nothing in the header moves');
    ok(after.whole, 'its words fit');
    match(after.note, /^Check page is done: Clean on Web.*\. The result is at the bottom of the page\.$/);
    ok(/^Check(ed\.| page is done:)/.test(after.drawn), `in the bar: ${after.drawn}`);
    await shot('header');
    // The author goes there with no button.
    await evaluate("document.getElementById('proof-status').scrollIntoView({ block: 'center', behavior: 'instant' })");
    await until(() => evaluate(STATE), ({ label, note }) => label === 'Check page' && !note);
    await still();
    await shot('next');
    equal(await evaluate(HIGH), high, 'the next step makes the header neither higher nor lower');
    if (width * 16 / text >= 1000) deepEqual((await evaluate(STATE)).check, before.check);
    else {
      // In little room Publish request has its place now, up to the same edge.
      const [check, ends] = await evaluate(`[${query(CHECK)}.checkVisibility(),
        ${query(PUBLISH)}.getBoundingClientRect().right]`);
      const edge = width < 600 ? 12 : 16;
      deepEqual([check, Math.abs(width - edge - ends) < 1], [false, true], `Publish request ends at ${ends}`);
    }

    // With a text open the answer goes over its hint, which is back once the result is seen.
    await start();
    await write();
    ok((await evaluate(STATE)).hint, 'the open text has its hint');
    const over = await answered();
    deepEqual([over.label, over.hint], ['Show result', '']);
    await evaluate("document.getElementById('proof-status').scrollIntoView({ block: 'center', behavior: 'instant' })");
    await until(() => evaluate(STATE), ({ label, drawn, hint }) => label === 'Check page' && !drawn && hint);

    // One that couldn't finish has nothing to show: the button stays, and trying again is one press.
    what = 'fails';
    const pressed = await start(), failed = await answered();
    deepEqual([failed.label, failed.check, failed.y, failed.focus],
      ['Check page', pressed.check, pressed.y, pressed.focus]);
    equal(failed.note, 'Check page couldn’t finish. The result is at the bottom of the page.');
    ok(failed.drawn.startsWith('Check page couldn’t finish.'), `in the bar: ${failed.drawn}`);
    what = 'pass';
    await evaluate(`${query(CHECK)}.click()`);
    await until(() => evaluate(STATE), ({ label, note }) => label === 'Show result' && / is done: /.test(note));
  });
}

for (const [width, theme, text] of /** @type {const} */ ([[1440, 'light', 16], [768, 'light', 16], [390, 'dark', 16],
  [390, 'light', 32]])) {
  test(`at ${width} ${theme} ${text} px Check page takes nobody to its result by itself`, {
    skip: !findChrome(), timeout: 240000,
  }, async (t) => {
    const page = await article(t, width, theme, text, prove);
    const { evaluate, press, height, still, check, start, answered, wheel, write, shot } = page;
    /** What was read out since "Checking": the bar's words, once, and nothing from the result's own region. */
    const heard = async (/** @type {string} */ note) => {
      const since = async () => {
        const said = (await evaluate('window.said')).filter(([, words, live]) => live && words);
        return said.slice(said.findLastIndex(([who, words]) => who === 'result' && words.startsWith('Checking')) + 1);
      };
      deepEqual(await until(since, (said) => said?.length > 0), [['bar', note, true]]);
    };

    const pressed = await start(), waited = await answered();
    console.log(`DONE ${width} ${text} waited ${JSON.stringify(waited)}`);
    deepEqual([waited.y, waited.focus, waited.words], [pressed.y, pressed.focus, pressed.words], 'nothing moves');
    equal(waited.label, 'Show result');
    await heard(waited.note);

    // Reading: the wheel, and nothing else. Focus is still on Check page.
    await start();
    await wheel(1500);
    const reading = await evaluate(STATE), read = await answered();
    console.log(`DONE ${width} ${text} reading ${JSON.stringify([reading, read])}`);
    equal(read.focus, reading.focus);
    ok(Math.abs(read.words - reading.words) <= 1, 'the words stay where the author reads them');
    ok(/^Check(ed\.| page is done:)/.test(read.drawn) && read.inWindow, `the bar says it: ${read.drawn}`);
    equal(read.label, 'Show result');
    match(read.note, /^Check page is done: .+[^.]\. The result is at the bottom of the page\.$/);
    await heard(read.note);
    await shot('reading');
    // Its count can change, as with the Terminal's width: the bar follows, and doesn't say it again.
    const NOW = 'Clean on Web and Email · Terminal: 1 difference from Web';
    await evaluate(`document.getElementById('proof-state').textContent = '${NOW}'`);
    await still();
    const changed = await evaluate(STATE);
    ok(changed.note.startsWith(`Check page is done: ${NOW}. `), changed.note);
    ok([changed.note, 'Checked. Terminal: 1 difference.'].includes(changed.drawn), changed.drawn);
    {
      // The same place has what the check found. It may come after, and doesn't cover the answer.
      const line = query('[data-slot=agility-said-line] [data-slot=agility-found]');
      await evaluate(`${query('[data-slot=agility-surface-parity]')}.append(' · late')`);
      await until(() => evaluate(`${line}.textContent`), (words) => / · (late|more in Proof)$/.test(words));
      await still();
      const later = await evaluate(STATE);
      deepEqual([later.drawn, later.found], [changed.drawn, '']);
    }
    await evaluate(`scrollTo({ top: 0, behavior: 'instant' }); ${query(CHECK)}.focus()`);
    await still();
    await shot('top');
    await press('Enter');
    await still();
    const went = await evaluate(STATE);
    deepEqual([went.focus, went.label, went.note], ['proof-status', 'Check page', ''], 'it leads to the result');
    ok(went.result >= 0 && went.result < height);
    match(await evaluate(WORD), /^(Clean|Blocked|\d)/, 'and starts no new check');
    const told = (await evaluate('window.said')).filter(([who, words]) => who === 'bar' && /^Check page/.test(words));
    equal(told.length, 1, 'it was said once');
    // The next press does. In little room Publish request has taken its place.
    if (width >= 1000) {
      await check();
      await answered();
    } else {
      deepEqual(await evaluate(`[${query(CHECK)}, ${query(PUBLISH)}].map((node) => node.checkVisibility())`),
        [false, true]);
    }

    // Writing: a paragraph's words are open, and letters go in.
    await start();
    await write();
    for (const letter of 'more') await press(letter);
    await still();
    const writing = await evaluate(STATE), wrote = await answered();
    console.log(`DONE ${width} ${text} writing ${JSON.stringify([writing, wrote])}`);
    deepEqual([wrote.focus, wrote.label], [writing.focus, 'Show result'], 'the caret stays');
    ok(Math.abs(wrote.words - writing.words) <= 1, 'and the words');
    ok(writing.hint, 'the open text has its hint');
    ok(/^Check(ed\.| page is done:)/.test(wrote.drawn) && wrote.inWindow, `the bar says it: ${wrote.drawn}`);
    equal(wrote.hint, '', 'over the hint');
    await shot('writing');
    await press('x');
    ok(await evaluate("(document.activeElement.value ?? document.activeElement.textContent).includes('morex')"),
      'the letters go on');
    equal((await evaluate(STATE)).label, 'Show result');
    // An edit is a new page: the old result is gone, and so is the way to it.
    await press('Escape');
    await until(() => evaluate(WORD), (state) => /^Not/.test(state));
    await still();
    const edited = await evaluate(STATE);
    deepEqual([edited.label, edited.live], ['Check page', null]);
    equal(edited.note, '');
  });
}
