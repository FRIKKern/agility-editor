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
import { EDITOR } from '../test-support/dev-editor-tab.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';
import { PAINT } from './lib/keyboard-journey.mjs';

/** @typedef {import('../test-support/text-owner-author.mjs').Author} Author */
const THEIRS = 'From someone else.', MORE = ' And more', FORM = '[aria-label="Edit paragraph"][role=group]';
const item = (/** @type {string} */ name, /** @type {string} */ value) => `document.querySelector(
  'ui-segmented-control[aria-label="${name}"] ui-segmented-control-item[value="${value}"]')`;
const EMAIL = "document.querySelector('ui-segmented-control-item[value=email]')";
const VIEW = "[...document.querySelectorAll('[data-slot=agility-bar] button')].find((each) => "
  + "each.textContent.trim() === 'View')";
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

/** The button goes down and comes up, as a hand does. @param {Author} a @param {string} find
 * @param {() => Promise<unknown>} [meanwhile] */
async function press(a, find, meanwhile = () => sleep(90)) {
  const move = mouse(a);
  await a.evaluate(`${find}.scrollIntoView({ block: 'nearest', behavior: 'instant' })`);
  await a.react(100);
  const spot = await a.evaluate(near(find));
  await move('mouseMoved', spot);
  await move('mousePressed', spot, true);
  await meanwhile();
  await move('mouseReleased', spot);
}

/** Takes the form's own block by its words to below the last one. @param {Author} a */
async function drop(a) {
  const move = mouse(a), from = await a.evaluate(`(() => { const r = ${a.block('p1')}.getBoundingClientRect();
    return { x: r.left + 6, y: r.top + 8 }; })()`);
  const low = await a.evaluate(`${a.block('p2')}.getBoundingClientRect().bottom + 8`);
  const order = () => a.evaluate(`JSON.stringify(${EDITOR}.section.layout)`), was = await order();
  await move('mouseMoved', from);
  await move('mousePressed', from, true);
  for (let i = 1; i <= 8; i++) {
    await move('mouseMoved', { x: from.x, y: from.y + (low - from.y) * i / 8 }, true);
    await a.evaluate(PAINT);
  }
  await move('mouseReleased', { x: from.x, y: low });
  assert.ok(await soon(async () => await order() !== was), 'the block is moved');
  assert.ok(await soon(() => a.evaluate(`!document.querySelector('[data-held]')`)), 'the landing');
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

/** On a phone the surfaces are in More. @param {Author} a */
async function emailInMore(a) {
  // At 200 % the sticky header can leave More above the screen even after scrollIntoView.
  await a.evaluate("scrollTo({ top: 0, behavior: 'instant' })");
  await press(a, "document.querySelector('#more ui-popover-trigger button')", () => comes(a));
  await a.react(400);
  await press(a, EMAIL);
  assert.ok(await a.evaluate("!!document.querySelector('#mail-preview:not([hidden])')"), 'Email opens');
}

/** @type {Record<string, { go: (a: Author) => Promise<void>, x?: string, order?: number[], width?: number,
 *   size?: number }>} */
const WAYS = {
  Compact: { go: (a) => press(a, item('Screen size', 'compact'), () => comes(a)) },
  'a preview width': { async go(a) {
    await press(a, VIEW, () => comes(a));
    await a.react(400);
    await press(a, item('Preview width', '375'));
  } },
  Email: { go: (a) => press(a, EMAIL, () => comes(a)) },
  'another text': { go: onText },
  'a letter, and another text': { x: 'x', async go(a) {
    await note(a);
    await letter(a);
    await press(a, a.block('p2'));
  } },
  'its own block dropped, a letter, and another text': { x: 'x', order: [0, 2, 1], async go(a) {
    // While the change still waits, it ends a drag without moving the block (../src/canvas/press-on.js).
    await note(a);
    await drop(a);
    await letter(a);
    await press(a, a.block('p2'));
  } },
  'another text, on a phone': { width: 390, go: onText },
  'another text, on a phone at 200 %': { width: 390, size: 32, go: onText },
  'Email, on a phone': { width: 390, go: emailInMore },
  'Email, on a phone at 200 %': { width: 390, size: 32, go: emailInMore },
};
for (const [how, { go, x = '', order = [0, 1, 2], width = 1440, size }] of Object.entries(WAYS)) {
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
      assert.deepEqual(await a.stored(), order.map((i) => all[i]));
      if (await a.writing()) await a.press('Escape');
      await a.evaluate(`document.querySelector('bp-agility').focusBlock('p1')`);
      await a.press('z', CTRL);
      await a.rest();
      all[1] = THEIRS;
      assert.deepEqual(await a.stored(), order.map((i) => all[i]), 'one Undo');
      assert.equal(await see(), null, 'and it is over');
    } finally { await a.close(); }
  });
}
