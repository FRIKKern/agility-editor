// An app under contract 0.2 that has the panel. A picture has a label, and no caption or alt text. The caption was
// refused and waits, and the first alt text beside it goes in alone (alt-text-goes-in.test.mjs), but never over somebody
// else's, which can have come while the panel didn't look: under a press on the canvas, or as the app hears of the
// refusal. The author's words then stay in their fields.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { field, SRC, story } from '../test-support/first-picture-app.mjs';
import { quiet, view } from '../test-support/held-saves.mjs';

const PICTURE = { id: 'img', type: 'figure', src: SRC, label: 'Pier 4' }, ALT = 'A pier', CAPTION = 'At dawn';
const LEFT = /^Your edit to Block content on “Pier 4” wasn’t applied\. .* Select the block to return to it\.$/;
const words = () => [field('alt').value, field('caption').value];
const left = () => view.document.querySelector('[data-slot=agility-block-errors]')?.textContent ?? '';
const choose = async (/** @type {any} */ me, /** @type {string} */ id) => { me.editor.focusBlock(id); await quiet(); };

/** The caption is refused and waits, and the author has written the alt text, and is still in its field.
 * @param {import('node:test').TestContext} t @param {boolean} [late] the app answers when the test says so */
async function refused(t, late = false) {
  const me = await story(t, PICTURE, { late });
  await me.write('caption', CAPTION);
  await me.leave('caption');
  await me.write('alt', ALT);
  return me;
}

/** Leaves the alt text with a press on the canvas. @param {any} me @param {() => unknown} meanwhile while it is down
 * @param {string} [to] the block that is pressed */
async function press(me, meanwhile, to = '') {
  const canvas = me.editor.querySelector('[data-slot=agility-canvas]');
  canvas.dispatchEvent(new view.Event('pointerdown', { bubbles: true }));
  if (to) me.editor.focusBlock(to);
  await me.leave('alt');
  await meanwhile();
  await quiet();
  canvas.dispatchEvent(new view.Event('pointerup', { bubbles: true }));
  await me.later(20);
  await quiet();
}
const THEIRS = { op: 'patch-block', id: 'img', set: { alt: 'Theirs' } };

for (const [to, comes] of /** @type {[string, boolean][]} */ ([['', true], ['p1', false]])) {
  const what = `${to ? 'another block' : 'the canvas'} is pressed, ${comes ? 'theirs comes' : 'nothing comes'}`;
  test(`${what} while the button is down, and the caption waits`, async (t) => {
    const me = await refused(t);
    await press(me, () => comes && ok(me.editor.apply(THEIRS)), to);
    const alt = comes ? 'Theirs' : ALT;
    deepEqual([me.now(), me.stored(), me.sent], [{ ...PICTURE, alt }, me.now(), [{ alt }]]);
    if (to) {
      match(left(), LEFT);
      await choose(me, 'img');
    }
    deepEqual([words(), left()], [[ALT, CAPTION], ''], 'the author’s words are in their fields');
    equal(me.errors.length, 2, 'the app hears that the two were refused, and nothing more');
    ok(me.warns(), 'the page still has words that aren’t in it');
    await choose(me, 'p1');
    match(left(), LEFT);
    await me.settle();
  });
}

for (const late of [false, true]) {
  test(`an app puts in its own as it hears of the refusal${late ? ', and answers it later' : ''}`, async (t) => {
    const me = await refused(t, late);
    me.editor.addEventListener('bp-agility:error', () => ok(me.editor.apply(THEIRS)), { once: true });
    await me.leave('alt');
    if (late) await me.answer();
    deepEqual([me.now(), me.stored(), me.sent], [{ ...PICTURE, alt: 'Theirs' }, me.now(), [{ alt: 'Theirs' }]]);
    deepEqual([words(), me.waits()], [[ALT, CAPTION], 0]);
    await choose(me, 'p1');
    match(left(), LEFT);
    await me.settle();
  });
}

for (const set of [{ alt: 'Theirs' }, {}]) {
  const what = set.alt ? 'with its own' : 'without one';
  test(`a host puts the page in anew, ${what}, as it hears of the refusal: nothing is sent to it`, async (t) => {
    const me = await refused(t);
    const { section } = me.editor;
    Object.assign(section.blocks.find((/** @type {any} */ { id }) => id === 'img'), set);
    me.editor.addEventListener('bp-agility:error', () => { me.editor.section = section; }, { once: true });
    await me.leave('alt');
    deepEqual([me.now(), me.sent], [{ ...PICTURE, ...set }, []]);
    await me.settle();
  });
}
