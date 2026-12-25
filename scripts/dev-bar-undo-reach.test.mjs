// Undo and Redo as Agility's own page has them, in the row at the top, in headless Chrome: by keys after a Delete, and
// by a mouse after a save that failed and while the host has locked the page. With AGILITY_EVIDENCE_DIR set the last
// two save undo-<what>-<look>.png there.
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { keyboard, SHIFT } from '../test-support/dev-editor-tab.mjs';
import { devLooks, lookName } from '../test-support/dev-looks.mjs';
import {
  block, button, CANVAS, CAPTURES, EDITOR, open, READY, shot, tabTo, visibleFocus,
} from '../test-support/focus-scroll.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { NO_TRIES } from '../test-support/own-tries.mjs';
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
/** The whole page: the words of every block as they are drawn, and the page the editor has. */
const PAGE = `(() => ({ section: ${EDITOR}.section,
  drawn: [...document.querySelectorAll('[data-slot=agility-canvas] [data-block-id]')].map((block) => [
    block.dataset.blockId, [...block.querySelectorAll('h1, h2, p, li')].filter((one) => !one.querySelector('p'))
      .map((one) => one.textContent).join('|')]) }))()`;
/** No text is open, and no save is on its way. */
const REST = `!${EDITOR}.hasAttribute('draft-saving') && !document.querySelector('[data-slot=agility-text]')`;
/** How each is drawn, and whether it is off to a screen reader and to a mouse. */
const LOOK = `${JSON.stringify(Object.values(STEP))}.map((at) => { const node = document.querySelector(at);
  const { color, cursor } = getComputedStyle(node);
  return { ink: color, off: node.getAttribute('aria-disabled') === 'true', no: cursor === 'not-allowed' }; })`;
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
  const kept = async () => { const { rev, section } = await page.draft(); return { rev, section }; };
  const was = await evaluate(PAGE), { section: stored } = await kept();
  /** The page with these words after those the two paragraphs had, and all else as it was. */
  const more = (one, two = '') => {
    const add = { [ONE]: one, [TWO]: two };
    const all = (section) => ({ ...section, blocks: section.blocks.map((block) => add[block.id]
      ? { ...block, text: block.text + add[block.id] } : block) });
    return { section: all(was.section), stored: all(stored),
      drawn: was.drawn.map(([id, words]) => [id, words + (add[id] ?? '')]) };
  };
  const mouse = (type, x, y, how = {}) => send('Input.dispatchMouseEvent', { type, x, y, ...how });
  return { ...page, kept, none: more(''), first: more(' First.'), both: more(' First.', ' Second.'),
    away: () => mouse('mouseMoved', 5, 700),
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
      await mouse('mouseMoved', x, y);
      for (const type of ['mousePressed', 'mouseReleased']) await mouse(type, x, y, { button: 'left', clickCount: 1 });
    },
    /** The whole page is this, as it is drawn and as the editor has it. */
    async shows({ section, drawn }, when) { deepEqual(await evaluate(PAGE), { section, drawn }, when); },
    /** And so it is on the server, once the save has come. */
    async stores({ stored: want }, when) {
      for (let i = 0; i < 160 && !isDeepStrictEqual((await kept()).section, want); i++) await pause(50);
      deepEqual((await kept()).section, want, `${when}: what is stored`);
      await wait(REST);
    } };
}

for (const look of /** @type {import('../test-support/dev-looks.mjs').LOOKS} */ ([[390, 'compact', 'light', 16],
  [1000, 'wide', 'light', 16]])) {
  test(`At ${lookName(look)} Undo and Redo are pressed after a save that failed`, { timeout: 90000 }, async (t) => {
    const page = await hand(t, look), { evaluate, wait, none, first, both, write, press, shows, stores } = page;
    ok(none.drawn.length > 15 && none.drawn.every(([, words]) => words), 'the words of every block are read');
    await page.shot('undo-rest');
    await evaluate(DISK);
    await evaluate(NO_TRIES); // Only the author's saves are counted, and stored.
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
    deepEqual((await page.kept()).section, none.stored, 'nothing has been stored so far');
    // Saving works again.
    await evaluate('window.full = false');
    await page.click(RETRY);
    await stores(first, 'after Undo and Retry save');
    await shows(first, 'and the page says the same');
    await press('redo');
    await stores(both, 'after Redo');
    await shows(both, 'and the page says the same');
  });

  test(`At ${lookName(look)} Undo and Redo say that the host has locked the page`, { timeout: 90000 },
    async (t) => {
      const page = await hand(t, look), { evaluate, wait, first, both, write, press, shows, stores } = page;
      await write(ONE, ' First.');
      await stores(first, 'the first');
      await write(TWO, ' Second.');
      await stores(both, 'both');
      await press('undo');
      await stores(first, 'after Undo');
      await page.away();
      await pause(500);
      const on = await evaluate(LOOK), { rev } = await page.kept();
      deepEqual(on.map(({ off, no }) => [off, no]), [[false, false], [false, false]], 'both have a step');
      /** Off to a screen reader and a mouse, and in another ink than when they work. */
      const off = async (when) => (await evaluate(LOOK)).forEach((now, i) => {
        deepEqual([now.off, now.no], [true, true], when);
        notEqual(now.ink, on[i].ink, `${when}: the ink of what is off`);
      });
      ok((await evaluate(SAID)).startsWith('Undid: '), 'the row says what was undone');
      for (const [side, by] of [['undo', 'mouse'], ['redo', 'mouse'], ['undo', 'Enter']]) {
        const at = `${side} by ${by}`;
        if (by === 'Enter') await evaluate(`document.querySelector('${STEP[side]}').focus()`);
        const said = await evaluate(SAID);
        await evaluate(`${EDITOR}.readOnly = true`);
        await pause(500);
        await off(`${at}: locked`);
        equal(await evaluate(SAID), said, `${at}: the lock itself says nothing in the row`);
        if (by === 'Enter') await page.key('Enter'); else await press(side);
        await pause(500);
        equal(await evaluate(SAID), 'This page can’t be edited now.', at);
        await page.shot(`undo-locked-${side}-${by}`);
        await shows(first, `${at} leaves the page`);
        deepEqual(await page.kept(), { rev, section: first.stored }, `${at} sends nothing`);
        await off(`${at}: pressed`);
        // The same press works once the lock is gone, so it was the lock that said no.
        await evaluate(`${EDITOR}.readOnly = false`);
        if (by === 'Enter') await evaluate('document.activeElement.blur()');
        await page.away();
        await wait(`JSON.stringify(${LOOK}) === ${JSON.stringify(JSON.stringify(on))}`);
      }
      await press('redo');
      await stores(both, 'after Redo');
      await shows(both, 'and the page says the same');
    });
}
