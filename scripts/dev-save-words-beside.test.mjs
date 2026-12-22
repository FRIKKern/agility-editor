// What the page says of saving never lies over other words, whatever else is said in the same place: Reset's line, or
// what must be fixed before the page can be published. And a press on the canvas isn't moved by what comes meanwhile,
// however the press ends: by a second press, with two fingers, by a finger's tap, or in another window.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clear, open, options, REASON } from '../test-support/save-words.mjs';
import { soon } from '../test-support/text-owner-author.mjs';

const RETRY = `document.querySelector('#retry-save button')`;

/** A save is on its way that the server will refuse. @param {import('../test-support/save-words.mjs').SavePage} a */
async function refusing(a) {
  a.hold({ how: 422, body: { error: REASON } });
  await a.write(' More');
  await a.sent();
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
