// A press on the bar's Undo and Redo, by mouse and by finger, while a text is open far down a long article in headless
// Chrome: the caret is in the text again, the next letter goes there, and the page doesn't scroll away from it.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { devLooks, EDITOR, lookName } from '../test-support/dev-looks.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { findChrome } from './lib/chrome.mjs';

const BUTTON = (/** @type {string} */ name) => `bp-agility [data-slot=agility-bar] ui-button[aria-label=${name}] `
  + '[data-slot=button]';
const HERE = 'p6-2', FAR = 'h1';
/** Where the author is, and what can be seen of it. */
const NOW = `(() => {
  const box = document.activeElement, block = box.closest('[data-block-id]'), r = box.getBoundingClientRect();
  const line = parseFloat(getComputedStyle(box).lineHeight), text = box.localName === 'textarea';
  // The caret stands on the first line or the last in these texts.
  const y = text && box.selectionStart > 20 ? r.bottom - line / 2 : r.top + line / 2;
  const top = document.elementFromPoint(r.left + 12, y);
  return { at: block?.dataset.blockId ?? null, writes: text, caret: text ? box.selectionStart : null,
    words: text ? box.value.slice(-12) : box.localName + ' ' + (box.getAttribute('aria-label') ?? ''),
    seen: y > 0 && y < innerHeight && top === box, over: top === box ? '' : top?.outerHTML.slice(0, 80) ?? 'nothing',
    y: Math.round(y), scroll: Math.round(scrollY), window: innerHeight };
})()`;

for (const look of /** @type {import('../test-support/dev-looks.mjs').LOOKS} */ ([[1440, 'wide', 'light', 16],
  [390, 'compact', 'light', 16], [390, 'compact', 'light', 32]])) for (const by of ['mouse', 'finger']) {
  if (look[0] === 1440 && by === 'finger') continue;
  test(`at ${lookName(look)}, by ${by}: Undo and Redo leave the caret in the text`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const me = await devLooks(t), { evaluate, send, key, still, wait } = me;
    if (by === 'finger') await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await me.open(look, longArticle());
    const press = async (/** @type {string} */ name) => {
      const at = await evaluate(`(() => { const el = document.querySelector('${BUTTON(name)}');
        const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        return { x, y, off: el.hasAttribute('data-disabled'), top: el.contains(document.elementFromPoint(x, y)) }; })()`);
      ok(at.top && !at.off, `${name} can be pressed: ${JSON.stringify(at)}`);
      if (by === 'finger') {
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y }] });
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
      }
      await still();
      await new Promise((done) => { setTimeout(done, 300); });
      const now = await evaluate(NOW);
      console.log(`UNDO ${lookName(look)} ${by} ${name}: ${JSON.stringify(now)}`);
      return now;
    };
    const write = (/** @type {string} */ text) => send('Input.insertText', { text });
    const text = (/** @type {string} */ id) => evaluate(`(() => { const b = ${EDITOR}.section.blocks
      .find(({ id }) => id === '${id}'); return b.heading ?? b.text; })()`);
    const goTo = async (/** @type {string} */ id) => {
      await evaluate(`${EDITOR}.focusBlock('${id}')`);
      await key('Enter');
      await wait("document.activeElement.localName === 'textarea'");
      await still();
    };

    // A step far up the page first, then two in the text the author is in.
    await goTo(FAR);
    await write(' FAR');
    await key('Escape');
    const start = await text(HERE);
    await goTo(HERE);
    await write(' ONE');
    await key('Escape');
    await goTo(HERE);
    await write(' TWO');
    await still();
    const before = await evaluate(NOW);
    console.log(`UNDO ${lookName(look)} ${by} before: ${JSON.stringify(before)}`);

    let now = await press('Undo');
    deepEqual([now.at, now.writes, now.caret], [HERE, true, `${start} ONE`.length], 'the words just written are undone');
    ok(now.seen, `the caret can be seen, and not under ${now.over}`);
    if (before.seen) ok(Math.abs(now.scroll - before.scroll) <= 40, `scrolled ${now.scroll - before.scroll} px`);
    now = await press('Redo');
    deepEqual([now.at, now.writes, now.caret], [HERE, true, `${start} ONE TWO`.length]);
    await press('Undo');
    now = await press('Undo');
    deepEqual([now.at, now.writes, now.caret], [HERE, true, start.length], 'in a text without new words too');
    await write('Z');
    await key('Escape');
    equal(await text(HERE), `${start}Z`, 'the next letter is there');

    // The step before that is far up the page. The caret goes with it, and can be seen.
    await goTo(HERE);
    await press('Undo');
    now = await press('Undo');
    deepEqual([now.at, now.writes], [FAR, true]);
    ok(now.seen, `the caret can be seen, and not under ${now.over}`);
    await write('Y');
    await key('Escape');
    ok((await text(FAR)).endsWith('Y'), 'and the next letter is there');
    const undo = await evaluate(`document.querySelector('${BUTTON('Undo')}').getBoundingClientRect().top`);
    ok(undo >= 0 && undo < now.window, 'Undo is still in view');
  });
}
