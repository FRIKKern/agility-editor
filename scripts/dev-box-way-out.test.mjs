// Every way out of "Edit paragraph" with something in it that isn't finished. An address that is written and not
// applied is never guessed at and never dropped: the form stays, and says what to do. Undo's keys inside the form are
// the form's own. And the form knows when a press is over.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FORM, LINK, open, skip } from '../test-support/open-form.mjs';
import { CTRL, ONE, REDO, soon, TITLE, TWO } from '../test-support/text-owner-author.mjs';
import { VIEW } from '../test-support/view-tools.mjs';

const HALF = 'https://ex', WHOLE = 'https://example.org/guide', options = { skip, timeout: 120000 };
const SAYS = /Press Apply link, or clear the address\./;
const pressed = (/** @type {string} */ bar, /** @type {string} */ value) =>
  `document.querySelector('[data-slot=${bar}] ui-segmented-control-item[value="${value}"]')`;
/** The form is open with all that was in it, it says why, and no link was made or stored.
 * @param {import('../test-support/open-form.mjs').FormPage} a @param {string} address */
async function stays(a, address, focus = true) {
  await a.react(500);
  const { form } = await a.seen();
  assert.equal(form, `${ONE} More`, 'the words are in the form');
  assert.equal(await a.evaluate(`${LINK}.value`), address, 'so is the address');
  assert.match((await a.told()).join('\n'), SAYS, 'it says what to do');
  if (focus) assert.equal(await a.evaluate(`document.activeElement === ${LINK}`), true, 'the focus is at the address');
  assert.equal(await a.evaluate(`document.querySelectorAll('[data-block-id=p1] a').length`), 0, 'no link is made');
  assert.equal(await a.warns(), true, 'leaving asks');
  assert.deepEqual(await a.stored(), [TITLE, ONE, `${TWO} Earlier.`], 'nothing is stored, and nothing is undone');
}
/** A step that Undo could take. Then words in the form, "lamp" chosen, and an address that isn't applied.
 * @param {import('node:test').TestContext} t */
async function written(t, address = HALF) {
  const a = await open(t);
  await a.open('p2');
  await a.type(' Earlier.');
  await a.press('Escape');
  await a.rest();
  await a.openForm('p1');
  await a.type(' More');
  await a.select(4, 8);
  await a.evaluate(`${LINK}.focus()`);
  await a.type(address);
  return a;
}

/** @type {[string, (a: any) => Promise<unknown>, boolean?][]} */
const WAYS = [
  ['Apply paragraph', (a) => a.pressOn(a.button('Apply paragraph'))],
  ['Ctrl+Enter', (a) => a.press('Enter', CTRL)],
  ['Compact', (a) => a.pressOn(pressed('agility-bar', 'compact'))],
  ['a width', async (a) => {
    await a.pressOn(`document.querySelector('${VIEW}')`);
    await a.react(300);
    await a.pressOn(pressed('agility-viewport-bar', '430'));
  }],
  ['Undo', (a) => a.pressOn(a.button('Undo'))],
  ['Email', (a) => a.pressOn(pressed('agility-surface-bar', 'email'))],
  ['another block', (a) => a.pressOn(a.block('p2'), 1, 5), false],
];
for (const [name, way, focus] of WAYS) {
  test(`${name}, with an address that is half written: nothing is guessed or dropped`, options, async (t) => {
    const a = await written(t), view = await a.view();
    await way(a);
    await stays(a, HALF, focus);
    assert.equal(await a.view(), view, 'the view is as it was');
    if (focus === false) {
      assert.deepEqual(await a.evaluate(`document.querySelector('bp-agility').selected`), ['p2'],
        'the other block is chosen');
    }
  });
}

test('an address for new words never lands on the ones that were chosen before', options, async (t) => {
  const a = await written(t, '');
  await a.pressOn(a.button('Italic'));
  await a.evaluate(`${LINK}.focus()`);
  await a.type(WHOLE);
  await a.pressOn(pressed('agility-bar', 'compact'));
  await stays(a, WHOLE);
  // The author does what it says, for the words that were meant.
  await a.select(9, 15);
  await a.pressOn(a.button('Apply link'));
  await a.pressOn(pressed('agility-bar', 'compact'));
  assert.ok(await soon(async () => await a.view() === 'compact'), 'then the view changes');
  await a.rest();
  const runs = await a.runs(), link = runs.filter((/** @type {any} */ run) => JSON.stringify(run).includes(WHOLE));
  assert.deepEqual(link.map((/** @type {any} */ run) => run.text), ['stands']);
  assert.equal(runs.map((/** @type {any} */ run) => run.text).join(''), `${ONE} More`);
});

test('an address that is cleared, or is the one the words have, holds nothing; Escape throws it away', options,
  async (t) => {
    const a = await written(t);
    await a.pressOn(a.block('p2'), 1, 5);
    await stays(a, HALF, false);
    await a.evaluate(`${LINK}.focus()`);
    await a.press('a', CTRL);
    await a.press('Delete');
    assert.doesNotMatch((await a.told()).join('\n'), SAYS, 'it has nothing more to say');
    await a.pressOn(a.block('h1'), 1, 5);
    await a.rest();
    assert.equal((await a.seen()).form, null);
    assert.equal((await a.stored())[1], `${ONE} More`);

    await a.openForm('p1');
    await a.select(4, 8);
    await a.evaluate(`${LINK}.focus()`);
    await a.type(WHOLE);
    await a.pressOn(a.button('Apply link'));
    await a.applyForm();
    await a.rest();
    await a.openForm('p1');
    await a.select(4, 8);
    await a.evaluate(`${LINK}.focus()`);
    await a.type(WHOLE);
    await a.pressOn(a.block('p2'), 1, 5);
    await a.rest();
    assert.equal((await a.seen()).form, null, 'the words have that address already');

    await a.openForm('p2');
    await a.evaluate(`${LINK}.focus()`);
    await a.type(HALF);
    await a.press('Escape');
    await a.rest();
    assert.equal((await a.seen()).form, null);
    assert.deepEqual(await a.stored(), [TITLE, `${ONE} More`, `${TWO} Earlier.`]);
  });

test('a form without words says so again once its address is cleared', options, async (t) => {
  const a = await open(t);
  await a.openForm('p1');
  await a.press('a', CTRL);
  await a.press('Delete');
  await a.pressOn(a.block('p2'), 1, 5);
  await a.react(400);
  assert.match((await a.told()).join('\n'), /Enter paragraph text/);
  await a.evaluate(`${LINK}.focus()`);
  await a.type(HALF);
  await a.pressOn(a.block('p2'), 1, 5);
  await a.react(400);
  assert.match((await a.told()).join('\n'), SAYS);
  await a.evaluate(`${LINK}.focus()`);
  await a.press('a', CTRL);
  await a.press('Delete');
  await a.pressOn(a.block('h1'), 1, 5);
  await a.react(400);
  assert.equal((await a.seen()).form, '', 'it stays');
  assert.match((await a.told()).join('\n'), /Enter paragraph text/, 'with the reason that is left');
});

for (const [name, key, modifiers] of /** @type {[string, string, number][]} */ ([
  ['Undo', 'z', CTRL], ['Redo', 'z', REDO], ['Redo', 'y', CTRL]])) {
  test(`${name}’s key ${key} on a button in the form belongs to the form`, options, async (t) => {
    const a = await open(t);
    await a.openForm('p1');
    await a.type(' More');
    for (const label of ['Italic', 'Cancel paragraph']) {
      await a.evaluate(`${a.button(label)}.focus()`);
      await a.press(key, modifiers);
      await a.react(400);
      // The browser's own undo may take back a letter in the box.
      assert.match((await a.seen()).form ?? 'closed', /^The lamp stands here\./, `open, with the focus on ${label}`);
    }
    assert.equal(a.server.saves, 0, 'nothing is applied or sent');
    assert.equal(await a.evaluate(`document.activeElement.closest('${FORM}') !== null`), true, 'the focus stays');
  });
}

test('Email that is refused leaves the focus where the reason stands', options, async (t) => {
  const a = await open(t);
  await a.openForm('p1');
  await a.press('a', CTRL);
  await a.press('Delete');
  await a.pressOn(pressed('agility-surface-bar', 'email'));
  await a.react(400);
  assert.match((await a.told()).join('\n'), /Enter paragraph text/);
  assert.equal(await a.evaluate(`document.activeElement === document.querySelector('${FORM} textarea')`), true);
  await a.type('Again');
  await a.pressOn(pressed('agility-surface-bar', 'email'));
  assert.ok(await soon(() => a.evaluate(`document.querySelector('#mail-preview')?.getClientRects().length > 0`)),
    'then Email opens');
});

/** The release is never heard of. */
const DEAF = `for (const type of ['pointerup', 'mouseup', 'pointercancel']) addEventListener(type, (event) => {
  event.stopImmediatePropagation(); }, true)`;
for (const [name, button, after] of /** @type {[string, string, string][]} */ ([
  ['a press with the other button', 'right', ''],
  ['a press that ends in another window', 'left', `dispatchEvent(new Event('blur'))`]])) {
  test(`${name} doesn’t keep the form from being applied`, options, async (t) => {
    const a = await open(t);
    await a.openForm('p1');
    await a.type(' More');
    await a.evaluate(DEAF);
    // The browser's own menu would hold a headless Chrome.
    await a.evaluate(`addEventListener('contextmenu', (event) => { event.preventDefault();
      event.stopImmediatePropagation(); }, true)`);
    const spot = await a.evaluate(`(() => { const r = ${a.block('p2')}.getBoundingClientRect();
      return { x: r.left + 5, y: r.top + 5 }; })()`);
    await a.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...spot, button, clickCount: 1 });
    if (after) await a.evaluate(after);
    assert.ok(await soon(async () => (await a.stored())[1] === `${ONE} More`), 'the words are stored');
    assert.equal((await a.seen()).form, null);
  });
}
