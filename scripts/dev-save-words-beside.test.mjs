// What the page says of saving never lies over other words, whatever else is said in the same place: Reset's line, or
// what must be fixed before the page can be published. And a press on the canvas isn't moved by what comes meanwhile,
// however the press ends: by a second press, with two fingers, by a finger's tap, or in another window.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { freePort } from '../test-support/chrome-env.mjs';
import { author, soon } from '../test-support/text-owner-author.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const DIR = process.env.AGILITY_EVIDENCE_DIR, options = { skip: !findChrome(), timeout: 120000 };
const REASON = 'The second paragraph is longer than this page allows. Make it shorter, or split it in two.';
const RETRY = `document.querySelector('#retry-save button')`;
/** The lines of words and the buttons in the place, in the bar and at the top of the canvas that meet, two by two. */
const MEET = `(() => {
  const lines = [], editor = document.querySelector('bp-agility');
  const parts = [...document.querySelectorAll('#draft-error, #retry-save, #reset-status, #undo-reset, '
    + '[data-slot=agility-go-to-fix]'), editor.querySelector('[data-slot=agility-bar]'),
    editor.querySelector('[data-block-id] h1')];
  for (const part of parts) {
    const walk = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      // On a phone the bar hides some of its words in a box of 1 px, for a screen reader.
      if (node.parentElement.getBoundingClientRect().width <= 2) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const button = node.parentElement.closest('button'), rows = button ? [button.getBoundingClientRect()]
        : [...range.getClientRects()];
      for (const box of rows) {
        if (box.width > 1 && node.data.trim()) lines.push({ box, part, words: node.data.slice(0, 40) });
      }
    }
  }
  // A px of rounding between two lines of one paragraph is none.
  const meet = ({ box: a }, { box: b }) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1
    && b.top < a.bottom - 1;
  return lines.flatMap((one, i) => lines.slice(i + 1).filter((other) => meet(one, other)
    && !(one.part === other.part && one.part.matches('[data-slot=agility-bar]')))
    .map((other) => one.words + ' | ' + other.words));
})()`;

/** @param {import('node:test').TestContext} t @param {number} [width] @param {number} [px] the browser's text size */
async function open(t, width = 1440, px = 16) {
  const port = await freePort();
  assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
  const a = await author(port, 'page', { width });
  t.after(() => a.close());
  await a.send('Page.setFontSizes', { fontSizes: { standard: px, fixed: Math.round(px * 0.8) } });
  await a.reload();
  const shot = async (/** @type {string} */ name) => {
    if (!DIR) return;
    await mkdir(DIR, { recursive: true });
    const { data } = await a.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(DIR, `${name}-${width}${px > 16 ? '-200' : ''}.png`), Buffer.from(data, 'base64'));
  };
  const write = async (/** @type {string} */ words) => {
    await a.open('p1');
    await a.type(words);
    await a.press('Escape');
  };
  const top = () => a.evaluate(`${a.block('p2')}.getBoundingClientRect().top`);
  const spot = () => a.evaluate(`(() => { const r = ${a.block('p2')}.getBoundingClientRect();
    return { x: r.left + 5, y: r.top + 5 }; })()`);
  /** A pointer event on the second paragraph, as the browser sends it. @param {[string, number][]} events */
  const pointers = (events) => a.evaluate(`for (const [type, pointerId] of ${JSON.stringify(events)})
    ${a.block('p2')}.dispatchEvent(new PointerEvent(type, { pointerId, bubbles: true, composed: true }))`);
  return { ...a, shot, write, top, spot, pointers };
}
/** A save is on its way that the server will refuse. @param {Awaited<ReturnType<typeof open>>} a */
async function refusing(a) {
  a.hold({ how: 422, body: { error: REASON } });
  await a.write(' More');
  await a.sent();
}

/** @param {Awaited<ReturnType<typeof open>>} a @param {string} name */
async function clear(a, name) {
  await a.shot(name);
  assert.deepEqual(await a.evaluate(MEET), [], name);
}

for (const [width, px] of [[1440, 16], [390, 16], [1440, 32], [390, 32]]) {
  test(`“Saving…” stands clear of Reset’s line, at ${width} with ${px} px text`, options, async (t) => {
    const a = await open(t, width, px);
    await a.write(' Mine');
    await a.rest();
    await a.reset();
    await a.rest();
    assert.match(await a.evaluate(`document.querySelector('#reset-status').textContent`), /Undo reset/);
    a.hold();
    await a.pressOn(a.block('p1'), 2, 5);
    await a.opens();
    await a.type(' More');
    await a.press('Escape');
    await a.sent();
    await a.during(async () => {
      assert.equal(await a.said(), 'Saving…');
      await clear(a, 'saving-beside-reset');
    });
  });

  test(`what must be fixed stands clear of what is said of saving, at ${width}, ${px} px text`, options, async (t) => {
    const a = await open(t, width, px);
    const change = (/** @type {any} */ draft) => { draft.toFix = { text: 'The picture has no description.',
      blocks: [{ id: 'p1', name: 'Text' }] }; };
    a.hold({ how: 422, body: { error: REASON } });
    await a.write(' and more');
    await a.sent();
    await a.answered();
    a.hold({ change });
    await a.pressOn(RETRY);
    await a.sent();
    await a.answered();
    assert.match(await a.said(), /^Saved\.\nThis must be fixed/);
    await clear(a, 'saved-and-to-fix');
    await a.write(' still');
    await a.sent();
    await a.during(async () => {
      assert.match(await a.said(), /^Saving…\nThis must be fixed/);
      await clear(a, 'saving-and-to-fix');
    });
  });
}

test('Retry save can be pressed after the pointer was let go in another window', options, async (t) => {
  const a = await open(t);
  await refusing(a);
  // The release is never heard of.
  await a.evaluate(`for (const type of ['pointerup', 'mouseup', 'click']) addEventListener(type, (event) => {
    if (!window.back) event.stopImmediatePropagation(); }, true)`);
  await a.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...await a.spot(), button: 'left', clickCount: 1 });
  await a.evaluate(`dispatchEvent(new Event('blur'))`);
  await a.answered();
  await a.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 5, y: 5, button: 'left', clickCount: 1 });
  await a.evaluate('window.back = true');
  const before = a.server.saves;
  a.server.answer();
  await a.pressOn(RETRY);
  assert.ok(await soon(() => a.server.saves > before), 'the press reaches Retry save');
});

for (const [name, events] of /** @type {[string, [string, number][]][]} */ ([
  ['a second press that follows at once', [['pointerdown', 1], ['pointerup', 1], ['pointerdown', 1]]],
  ['the second of two fingers', [['pointerdown', 1], ['pointerdown', 2], ['pointerup', 1]]],
])) {
  test(`${name} holds the page as the first did`, options, async (t) => {
    const a = await open(t);
    await refusing(a);
    const was = await a.top();
    await a.pointers(events);
    await a.answered();
    assert.ok((await a.said()).endsWith(REASON), 'it is said at once');
    assert.equal(await a.top(), was, 'nothing moves while it is down');
    await a.pointers([['pointerup', events.at(-1)[0] === 'pointerup' ? 2 : 1]]);
    assert.ok(await soon(async () => await a.top() > was), 'then the message takes its room');
  });
}

test('a finger’s tap lands where the finger went down, although a refusal comes meanwhile', options, async (t) => {
  const a = await open(t, 390);
  await a.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await refusing(a);
  await a.evaluate(`addEventListener('click', ({ target, pointerType }) => {
    window.hit = { type: pointerType, id: target.closest('[data-block-id]')?.dataset.blockId,
      top: ${a.block('p2')}.getBoundingClientRect().top }; }, true)`);
  const was = await a.top(), { x, y } = await a.spot();
  await a.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await a.answered();
  assert.equal(await a.top(), was, 'nothing moves under the finger');
  await a.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.ok(await soon(() => a.evaluate('!!window.hit')), 'the tap is a click');
  assert.deepEqual(await a.evaluate('window.hit'), { type: 'touch', id: 'p2', top: was });
  assert.ok(await soon(async () => await a.top() > was), 'then the message takes its room');
});
