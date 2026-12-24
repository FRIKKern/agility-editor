// Undo and Redo as Agility's own page has them, in the row at the top, in headless Chrome: by keys after a Delete, and
// by a mouse after a save that failed and while the host has locked the page. With AGILITY_EVIDENCE_DIR set the last
// two save undo-<what>-<look>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { keyboard, SHIFT } from '../test-support/dev-editor-tab.mjs';
import { devLooks, lookName } from '../test-support/dev-looks.mjs';
import {
  block, button, CANVAS, CAPTURES, EDITOR, open, READY, shot, tabTo, visibleFocus,
} from '../test-support/focus-scroll.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { VIEW } from '../test-support/view-tools.mjs';

// The bar's Undo by keys after a Delete keeps the pressed Undo whole on screen (no jump to the block), and says
// its step with no box over the bar's Undo, Redo or View.
const box = (look, selector) => look.evaluate(`JSON.parse(JSON.stringify(${query(selector)}.getBoundingClientRect()))`);
const meets = (a, b) => a.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const LOOKS = [[320, 'dark', 32], [390, 'light', 32], [768, 'light', 32], [1440, 'light', 16]];
for (const [width, theme, size] of LOOKS) {
  test(`The bar's Undo stays in view at ${width}, ${size} px text, ${theme}`, { timeout: 60000 }, async (t) => {
    const look = await lookTab(t, CANVAS, CAPTURES);
    const { evaluate, send } = look;
    await send('Page.setFontSizes', { fontSizes: { standard: size, fixed: size === 32 ? 26 : 13 } });
    await open(look, width, theme);
    ok(await evaluate(`${EDITOR}.focusBlock('action')`));
    await keyboard(look).press('Delete');
    await until(() => evaluate(`${READY} && !${query(block('action'))}`), Boolean);
    await tabTo(look, button('Undo'), SHIFT);
    await keyboard(look).press('Enter');
    await until(() => evaluate(`${READY} && !!${query(block('action'))}`), Boolean);
    await shot(look, `bar-undo-${width}-${size}-${theme}`);
    await visibleFocus(look, button('Undo'));
    const NOTE = '[data-slot=agility-key-note]', note = await box(look, NOTE);
    equal(await evaluate(`${query(NOTE)}.textContent`), 'Undid: deleted Action “Open map”.');
    for (const part of [button('Undo'), button('Redo'), VIEW]) ok(!meets(note, await box(look, part)), part);
  });
}

const ONE = 'p1-1', TWO = 'p1-2', RETRY = '#retry-save [data-slot=button]';
const STEP = { undo: '.top ui-button[aria-label=Undo] [data-slot=button]',
  redo: '.top ui-button[aria-label=Redo] [data-slot=button]' };
/** What the two paragraphs say: as they are drawn, and in the page the editor has. */
const WORDS = `['${ONE}', '${TWO}'].map((id) => [
  [...document.querySelectorAll('[data-slot=agility-canvas] [data-block-id=' + id + '] p')]
    .filter((p) => !p.querySelector('p')).map((p) => p.textContent).join('|'),
  ${EDITOR}.section.blocks.find((block) => block.id === id).text])`;
/** No text is open, and no save is on its way. */
const REST = `!${EDITOR}.hasAttribute('draft-saving') && !document.querySelector('[data-slot=agility-text]')`;
/** Whether each is off to a screen reader and to a mouse. */
const OFF = `${JSON.stringify(Object.values(STEP))}.map((at) => { const node = document.querySelector(at);
  return [node.getAttribute('aria-disabled') === 'true', getComputedStyle(node).cursor === 'not-allowed'].join(); })`;
const SAID = `document.querySelector('[data-slot=agility-said-line]').innerText.trim()`;
/** Saves are refused while `full` is true. */
const DISK = `(() => { const real = fetch; window.full = true; window.refused = 0;
  window.fetch = async (to, init) => {
    if (init?.method !== 'PUT' || !window.full) return real(to, init);
    window.refused += 1;
    return Response.json({ error: 'The disk is full.' }, { status: 500 }); }; })()`;

/** An article with a hand at it. @param {any} t @param {any} look */
async function hand(t, look) {
  const page = await devLooks(t, undefined, true), { evaluate, send, still, wait } = page;
  await page.open(look, longArticle(3));
  const kept = async () => { const { rev, section } = await page.draft();
    return { rev, texts: [ONE, TWO].map((id) => section.blocks.find((one) => one.id === id).text) }; };
  const { texts: was } = await kept();
  return { ...page, kept, was, first: [`${was[0]} First.`, was[1]], both: [`${was[0]} First.`, `${was[1]} Second.`],
    /** Writes at the end of a paragraph and is done with it. */
    async write(id, text) {
      await evaluate(`${EDITOR}.focusBlock('${id}')`);
      await page.key('Enter');
      await wait(`document.activeElement.matches('[data-slot=agility-text]')`);
      await evaluate('document.activeElement.setSelectionRange(1e6, 1e6)');
      await send('Input.insertText', { text });
      await page.key('Escape');
      await wait(`!document.querySelector('[data-slot=agility-text]')`);
    },
    /** A press with the mouse in the middle of the button as it is drawn, and it is what lies on top there. */
    async press(side) {
      await still();
      const { x, y, on } = await evaluate(`(() => { const node = document.querySelector('${STEP[side]}');
        const { left, top, width, height } = node.getBoundingClientRect(), x = left + width / 2, y = top + height / 2;
        const on = document.elementFromPoint(x, y);
        return { x, y, on: node.contains(on) || (on?.outerHTML.slice(0, 200) ?? 'nothing') }; })()`);
      equal(on, true, `${side} lies on top at ${x}, ${y}`);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      }
    },
    /** Both paragraphs say this, as they are drawn and in the editor's page. */
    async shows(want, when) { deepEqual(await evaluate(WORDS), want.map((text) => [text, text]), when); },
    /** And so does the server, once the save has come. */
    async stores(want, when) {
      for (let i = 0; i < 160 && (await kept()).texts.join() !== want.join(); i++) await pause(50);
      deepEqual((await kept()).texts, want, `${when}: what is stored`);
      await wait(REST);
    } };
}

for (const look of /** @type {import('../test-support/dev-looks.mjs').LOOKS} */ ([[390, 'compact', 'light', 16],
  [1000, 'wide', 'light', 16]])) {
  test(`At ${lookName(look)} Undo and Redo are pressed after a save that failed`, { timeout: 90000 }, async (t) => {
    const page = await hand(t, look), { evaluate, wait, was, first, both, write, press, shows, stores } = page;
    await page.shot('undo-rest');
    await evaluate(DISK);
    const failed = (times) => wait(`refused >= ${times} && ${REST} && !document.querySelector('#retry-save').hidden
      && /not saved/.test(document.querySelector('#draft-error').textContent)`);
    await write(ONE, ' First.');
    await failed(1);
    await write(TWO, ' Second.');
    await failed(2);
    await shows(both, 'both are on the page');
    await page.shot('undo-refused');
    await press('undo');
    await failed(3);
    await shows(first, 'Undo takes back the last one, and only that');
    deepEqual((await page.kept()).texts, was, 'nothing has been stored so far');
    // Saving works again.
    await evaluate('window.full = false');
    await page.click(RETRY);
    await stores(first, 'after Undo and Retry save');
    await shows(first, 'and the page says the same');
    await press('redo');
    await stores(both, 'after Redo');
    await shows(both, 'and the page says the same');
  });

  test(`At ${lookName(look)} Undo and Redo take no press on a page the host has locked`, { timeout: 90000 },
    async (t) => {
      const page = await hand(t, look), { evaluate, first, both, write, press, shows, stores } = page;
      await write(ONE, ' First.');
      await stores(first, 'the first');
      await write(TWO, ' Second.');
      await stores(both, 'both');
      await press('undo');
      await stores(first, 'after Undo');
      deepEqual(await evaluate(OFF), ['false,false', 'false,false'], 'both have a step');
      const { rev } = await page.kept();
      await evaluate(`${EDITOR}.readOnly = true`);
      await page.still();
      deepEqual(await evaluate(OFF), ['true,true', 'true,true'], 'both say that they are off');
      await page.shot('undo-locked');
      for (const side of ['undo', 'redo']) {
        const before = await evaluate(SAID);
        await press(side);
        await pause(500);
        t.diagnostic(`${side}, locked. The row said “${before}”, and then “${await evaluate(SAID)}”`);
        await shows(first, `${side} leaves the words`);
        deepEqual(await page.kept(), { rev, texts: first }, `${side} sends nothing`);
        deepEqual(await evaluate(OFF), ['true,true', 'true,true'], 'and both are still off');
      }
      // The same press works once the lock is gone, so it was the lock that said no.
      await evaluate(`${EDITOR}.readOnly = false`);
      await press('redo');
      await stores(both, 'after Redo');
      await shows(both, 'and the page says the same');
    });
}
