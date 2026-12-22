// A press on the canvas isn't moved by a refusal that comes meanwhile, however the press ends: by its release, by a
// second press, with two fingers, by a finger's tap, or in another window. The refusal is said at once, and takes its
// room when the press is over (../src/chrome/press-still.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LONG, open, options } from '../test-support/save-words.mjs';
import { ONE, soon } from '../test-support/text-owner-author.mjs';

const RETRY = `document.querySelector('#retry-save button')`;

/** A save is on its way that the server will refuse. @param {import('../test-support/save-words.mjs').SavePage} a */
async function refusing(a) {
  a.hold({ how: 422, body: { error: LONG } });
  await a.write(' More');
  await a.sent();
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
    assert.ok((await a.said()).endsWith(LONG), 'it is said at once');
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

test('a refusal that comes while a block is pressed moves the page only once the press is over', options, async (t) => {
  const a = await open(t), { top } = a;
  const mouse = (/** @type {string} */ type, /** @type {{ x: number, y: number }} */ spot) =>
    a.send('Input.dispatchMouseEvent', { type, ...spot, button: 'left', clickCount: 1 });
  a.hold({ how: 422, body: { error: LONG } });
  await a.write(' More');
  await a.sent();
  const was = await top();
  const spot = await a.spot();
  await mouse('mousePressed', spot);
  await a.answered();
  assert.ok((await a.said()).endsWith(LONG), 'it is said at once');
  assert.equal(await top(), was, 'the block stays under the pointer');
  await mouse('mouseReleased', spot);
  await a.react(700);
  assert.deepEqual(await a.evaluate(`document.querySelector('bp-agility').selected`), ['p2'], 'the press took it');
  assert.ok(await top() > was, 'then the message takes its room');
  assert.equal((await a.words())[1], `${ONE} More`);
});
