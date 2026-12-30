// In Chrome, with a real mouse: words are written in "Edit paragraph", an agent changes the same paragraph, and the
// author presses something else. The words go in, the bar says that they replaced a change and goes on saying it, a
// screen reader gets it once, and one Undo brings the change back. So too with text at 200 % on a phone.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { REPLACED } from '../src/chrome/form-said.js';
import { shortOf } from '../src/chrome/said-fit.js';
import { freePort } from '../test-support/chrome-env.mjs';
import { author, CTRL, ONE, soon, TITLE, TWO } from '../test-support/text-owner-author.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

/** @typedef {import('../test-support/text-owner-author.mjs').Author} Author */
const THEIRS = 'From someone else.', MORE = ' And more', FORM = '[aria-label="Edit paragraph"][role=group]';
/** @param {Author} a */
const onText = async (a) => {
  await note(a);
  await press(a, a.block('p2'));
};
const near = (/** @type {string} */ find) => `(() => { const r = ${find}.getBoundingClientRect();
  return { x: r.left + Math.min(r.width / 2, 20), y: r.top + Math.min(r.height / 2, 14) }; })()`;

/** @param {Author} a */
const mouse = (a) => (/** @type {string} */ type, /** @type {{ x: number, y: number }} */ { x, y }, held = false) =>
  a.send('Input.dispatchMouseEvent', { type, x, y, clickCount: type === 'mouseMoved' ? 0 : 1,
    button: held || type !== 'mouseMoved' ? 'left' : 'none', buttons: held ? 1 : 0 });

/** The button goes down and comes up, as a hand does. @param {Author} a @param {string} find */
async function press(a, find) {
  const move = mouse(a);
  await a.evaluate(`${find}.scrollIntoView({ block: 'nearest', behavior: 'instant' })`);
  await a.react(100);
  const spot = await a.evaluate(near(find));
  await move('mouseMoved', spot);
  await move('mousePressed', spot, true);
  await sleep(90);
  await move('mouseReleased', spot);
}
/** By Tab the author goes on to the form's next button. The agent's change goes in then, and the form says so.
 * @param {Author} a */
async function note(a) {
  await a.press('Tab');
  await comes(a);
}
/** The agent's change comes some time after the author has left the box. Until then the button is held down: is the
 * form applied first, no change is replaced. @param {Author} a */
async function comes(a) {
  const says = () => a.evaluate(`document.querySelector('${FORM}').lastChild.textContent`);
  assert.ok(await soon(async () => /has changed/.test(await says())), 'the form says that the paragraph changed');
}
/** What the page asks the server for again comes late, as on a busy machine. @param {Author} a */
const slow = (a) => a.evaluate(`(() => { const { EventSource: Own } = window;
  window.EventSource = class extends Own { set onmessage(run) {
    super.onmessage = (event) => { setTimeout(() => run(event), 400); }; } }; })()`);
/** One more letter in the form, which takes its note away. @param {Author} a */
async function letter(a) {
  await a.evaluate(`document.querySelector('${FORM} textarea').focus()`);
  await a.press('End');
  await a.type('x');
  assert.equal(await a.evaluate(`document.querySelector('${FORM}').lastChild.textContent`), '');
}

/** @type {Record<string, { go: (a: Author) => Promise<void>, x?: string, width?: number, size?: number }>} */
const WAYS = {
  'a letter, and another text': { x: 'x', async go(a) {
    await note(a);
    await letter(a);
    await press(a, a.block('p2'));
  } },
  'another text, on a phone at 200 %': { width: 390, size: 32, go: onText },
};
for (const [how, { go, x = '', width = 1440, size }] of Object.entries(WAYS)) {
  test(`words that replace somebody else’s change: ${how}`, { skip: !findChrome(), timeout: 120000 }, async (t) => {
    const port = await freePort();
    assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
    const a = await author(port, 'page', { width, agent: { name: 'helper', token: 'test-only' } });
    try {
      if (size) await a.send('Page.setFontSizes', { fontSizes: { standard: size, fixed: 26 } });
      await slow(a);
      await a.openForm('p1');
      await a.type(MORE);
      await a.agent('p1', THEIRS);
      await a.react(300);
      // Every time a screen reader is given it.
      await a.evaluate(`(() => { window.read = 0;
        new MutationObserver((all) => {
          for (const { addedNodes } of all) for (const node of addedNodes) {
            if (node.textContent === ${JSON.stringify(REPLACED)}) window.read++;
          }
        }).observe(document.querySelector('[data-slot=agility-said-aloud]'), { childList: true });
      })()`);
      await go(a);
      const see = () => a.evaluate(`(() => {
        const line = [...document.querySelectorAll('[data-slot=agility-said-line] [data-words]')]
          .find((node) => node.textContent === ${JSON.stringify(REPLACED)});
        if (!line) return null;
        const r = line.getBoundingClientRect(), over = document.elementFromPoint(r.left + 4, r.top + r.height / 2);
        return { shown: line.dataset.said ?? line.textContent,
          at: [r.top, r.bottom, innerHeight, scrollY].map(Math.round),
          seen: r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth
            && (line.contains(over) || over === line.parentElement), cut: line.scrollWidth > line.clientWidth }; })()`);
      await a.react(400);
      const first = await see();
      const shot = process.env.AGILITY_EVIDENCE_DIR;
      if (shot) {
        const { writeFile } = await import('node:fs/promises');
        const { data } = await a.send('Page.captureScreenshot', { format: 'png' });
        await writeFile(`${shot}/${how.replace(/\W+/g, '-')}.png`, Buffer.from(data, 'base64'));
      }
      await a.rest();
      await a.react(3000);
      const last = await see(), all = [TITLE, `${ONE}${MORE}${x}`, TWO];
      t.diagnostic(JSON.stringify({ first, last }));
      for (const each of [first, last]) {
        assert.ok(each, 'it is said');
        assert.deepEqual([each.seen, each.cut], [true, false], JSON.stringify(each));
        assert.ok([REPLACED, shortOf(REPLACED)].includes(each.shown), each.shown);
      }
      assert.equal(await a.evaluate('window.read'), 1, 'read out once');
      assert.deepEqual(await a.stored(), all);
      if (await a.writing()) await a.press('Escape');
      await a.evaluate(`document.querySelector('bp-agility').focusBlock('p1')`);
      await a.press('z', CTRL);
      await a.rest();
      all[1] = THEIRS;
      assert.deepEqual(await a.stored(), all, 'one Undo');
      assert.equal(await see(), null, 'and it is over');
    } finally { await a.close(); }
  });
}
