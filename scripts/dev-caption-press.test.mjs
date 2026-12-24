// In Chrome with a mouse: one press on the words of a picture's caption, and what is typed goes in there, a space too.
// A press on the picture chooses it, and a drag from either carries it. AGILITY_CAPTURES keeps pictures.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const WORDS = 'A study in simple shapes, seen from the pier.';
const BLOCKS = [
  { id: 'title', type: 'heading', level: 1, heading: 'Welcome', wide: [1, 5, 2, 21], compact: [1, 1, 2, 9] },
  { id: 'photo', type: 'figure', src: '/media/start-shape.png', alt: 'A shape', caption: WORDS,
    wide: [2, 5, 8, 13], compact: [2, 1, 8, 7] },
  { id: 'last', type: 'paragraph', text: 'The doors close at nine.', wide: [8, 5, 9, 21], compact: [8, 1, 9, 9] },
];
const EDITOR = query('bp-agility'), PHOTO = "document.querySelector('bp-agility [data-block-id=photo]')";
const STATE = `(() => { const box = document.activeElement, open = box.localName === 'textarea';
  return { open: open && box.closest('[data-block-id]')?.dataset.blockId, value: open ? box.value : undefined,
    from: open ? box.selectionStart : undefined, selected: ${EDITOR}.selected.join(),
    caption: ${EDITOR}.section.blocks[1].caption, wide: document.documentElement.scrollWidth <= innerWidth,
    area: ${EDITOR}.section.layout.frames[innerWidth < 800 ? 'compact' : 'wide'].places.photo.area.join() }; })()`;

for (const width of [1440, 390]) {
  test(`one press on a caption’s words writes there, and a drag still carries the picture, at ${width}`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const { view, open, evaluate, send, key, capture } = await lookTab(t, BLOCKS, process.env.AGILITY_CAPTURES,
      { mouse: true });
    await view(width, 'light', 900);
    await open('/', `${EDITOR}?.readOnly === false && !!${EDITOR}.section`, 'light');
    await until(() => evaluate(`${PHOTO}.querySelector('img').naturalWidth > 0`), Boolean);
    const state = () => evaluate(STATE);
    const paint = () => evaluate('new Promise(requestAnimationFrame).then(() => new Promise(requestAnimationFrame))'
      + '.then(() => true)');
    const mouse = (/** @type {string} */ type, /** @type {any} */ at, buttons = 0) =>
      send('Input.dispatchMouseEvent', { type, ...at, buttons, ...(type === 'mouseMoved'
        ? { button: buttons ? 'left' : 'none' } : { button: 'left', clickCount: at.clickCount ?? 1 }) });
    const letter = (/** @type {string} */ c) => send('Input.dispatchKeyEvent', { type: 'keyDown', key: c, text: c });
    /** Down, up and the letters, as fast as the browser takes them. */
    const click = async (/** @type {any} */ at, text = '') => {
      await Promise.all([mouse('mouseMoved', at), mouse('mousePressed', at, 1), mouse('mouseReleased', at),
        ...[...text].map(letter)]);
      await paint();
    };
    /** Just before letter `n` of the caption, and the middle of the picture. */
    const words = (/** @type {number} */ n) => evaluate(`(() => { const range = document.createRange();
      const text = ${PHOTO}.querySelector('figcaption').firstChild;
      text.parentElement.scrollIntoView({ block: 'center', behavior: 'instant' });
      range.setStart(text, ${n}); range.setEnd(text, ${n} + 1); const r = range.getClientRects()[0];
      return { x: r.left + r.width / 4, y: (r.top + r.bottom) / 2 }; })()`);
    const picture = () => evaluate(`(() => { const r = ${PHOTO}.querySelector('img').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    const cursor = (/** @type {any} */ at) =>
      evaluate(`getComputedStyle(document.elementFromPoint(${at.x}, ${at.y})).cursor`);

    let want = `${WORDS.slice(0, 8)}of a few ${WORDS.slice(8)}`;
    await click(await words(8), 'of a few ');
    const now = await state();
    deepEqual([now.open, now.value, now.from, now.wide], ['photo', want, 17, true]);
    await capture(`caption-press-${width}`, '[data-block-id=photo]');
    await key('Escape');
    equal((await until(state, (at) => !at.open)).caption, want);
    const spot = await words(3);
    await mouse('mouseMoved', { ...spot, x: spot.x + 2 });
    await mouse('mouseMoved', spot);
    equal(await cursor(spot), 'text');
    await click(await picture());
    const chosen = await state();
    deepEqual([chosen.open, chosen.selected, chosen.caption], [false, 'photo', want]);
    equal((await evaluate(`${PHOTO}.querySelectorAll('textarea').length`)), 0);
    ok((await cursor(await picture())) !== 'text');

    // Now it is chosen, a handle for its height lies over the last line of the caption, in the middle, where an author
    // aims. A press there writes too, and a drag from the same spot is still the handle's.
    const over = () => evaluate(`(() => { const hit = ${PHOTO}.querySelector('[data-resize=s] > span');
      hit.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = hit.getBoundingClientRect(), at = { x: r.left + r.width / 2, y: r.top + 2 };
      const words = ${PHOTO}.querySelector('figcaption').getBoundingClientRect();
      const there = at.y > words.top && at.y < words.bottom;
      return there && document.elementFromPoint(at.x, at.y) === hit ? at : null; })()`);
    const held = await over();
    ok(held, 'the handle lies over the words');
    await click(held, 'xy');
    const typed = await state();
    deepEqual([typed.open, typed.value.length, typed.value.includes('xy')], ['photo', want.length + 2, true]);
    await key('Escape');
    equal((await until(state, (now) => !now.open)).caption, typed.value);
    ok(await evaluate(`${EDITOR}.undo()`));
    await until(state, (now) => now.caption === want);
    // On a phone, where the picture's height can be pulled in this page.
    if (width === 390) {
      await click(await picture());
      const low = (await state()).area, from = await over();
      ok(from, 'the handle lies over the words');
      await mouse('mouseMoved', from);
      await mouse('mousePressed', from, 1);
      for (const part of [0.3, 0.6, 1]) {
        await mouse('mouseMoved', { x: from.x, y: from.y + 130 * part }, 1);
        await paint();
      }
      await mouse('mouseReleased', { x: from.x, y: from.y + 130 });
      const pulled = await until(state, (now) => now.area !== low);
      deepEqual([pulled.open, pulled.caption], [false, want]);
      ok(await evaluate(`${EDITOR}.undo()`));
      await until(state, (now) => now.area === low);
    }

    // A double press marks a word, as in every other text.
    const at = await words(want.indexOf('simple') + 2);
    for (const clickCount of [1, 2]) {
      await mouse('mousePressed', { ...at, clickCount }, 1);
      await mouse('mouseReleased', { ...at, clickCount });
    }
    await paint();
    equal((await evaluate('getSelection().toString() || document.activeElement.value.slice('
      + 'document.activeElement.selectionStart, document.activeElement.selectionEnd)')).trim(), 'simple');
    await key('Escape');
    await until(state, (one) => !one.open);

    for (const [name, from] of /** @type {const} */ ([['its caption', () => words(3)], ['the picture', picture]])) {
      const was = (await state()).area, start = await from();
      await mouse('mouseMoved', start);
      await mouse('mousePressed', start, 1);
      const step = width === 390 ? 120 : 200; // from 80 px a block goes sideways
      for (const part of [0.2, 0.5, 1]) await mouse('mouseMoved', { x: start.x + step * part, y: start.y }, 1);
      await paint();
      await mouse('mouseReleased', { x: start.x + step, y: start.y });
      const after = await until(state, (one) => one.area !== was);
      deepEqual([after.open, after.caption], [false, want], `a drag from ${name}`);
      ok(await evaluate(`${EDITOR}.undo()`));
      await until(state, (one) => one.area === was);
    }
  });
}
