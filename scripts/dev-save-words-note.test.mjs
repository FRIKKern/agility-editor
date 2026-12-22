// The note beside the page, on keys and moves (../src/element/key-note.js), never lies over what the page says of
// saving, or over Reset's line. Where there is no room for both, it is said and not shown until there is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clear, open, options, REASON } from '../test-support/save-words.mjs';
import { ALT, soon } from '../test-support/text-owner-author.mjs';

/** A heading, and more under it than the window has room for. */
const ARTICLE = [{ id: 'h1', type: 'heading', level: 2, heading: 'Oil for the lamp' },
  ...Array.from({ length: 9 }, (_, i) => ({ id: `p${i + 1}`, type: 'paragraph',
    text: `${i + 1}. The lamp stands by the window and burns until the oil is gone. `.repeat(5).trim() }))];
/** What the note says, and whether it is shown. */
const NOTE = `(() => { const note = document.querySelector('[data-slot=agility-key-note]');
  return { text: note.textContent, shown: note.getBoundingClientRect().width > 2 }; })()`;
/** The page's top is in the window, where the note's spot can be the place. @param {any} a @param {string} name */
async function atTop(a, name) {
  await a.evaluate('scrollTo(0, 0)');
  await a.react(300);
  const note = await a.evaluate(NOTE);
  assert.ok(note.text, 'the note has words');
  await clear(a, name);
  return note;
}

for (const [width, px] of [[1440, 16], [390, 16], [1440, 32], [390, 32]]) {
  test(`the note stands clear of a refusal, at ${width} with ${px} px text`, options, async (t) => {
    const a = await open(t, width, px, ARTICLE);
    a.server.answer({ how: 422, body: { error: `${REASON} ${REASON} ${REASON}` } });
    await a.write(' More');
    await a.rest();
    await a.open('h1');
    assert.match((await atTop(a, 'note-hint-and-refusal')).text, /goes on in a paragraph below/);
    await a.press('Escape');
    await a.pressOn(a.block('h1'), 1, 5);
    for (const key of ['ArrowDown', 'ArrowUp']) {
      await a.press(key, ALT);
      await a.rest();
    }
    assert.match((await atTop(a, 'note-move-and-refusal')).text, /^Moved/);
  });

  test(`the note stands clear of Reset’s line, at ${width} with ${px} px text`, options, async (t) => {
    const a = await open(t, width, px, ARTICLE);
    await a.write(' Mine');
    await a.rest();
    await a.reset();
    await a.rest();
    await a.pressOn(`document.querySelector('#undo-reset button')`);
    await a.rest();
    assert.match(await a.evaluate(`document.querySelector('#reset-status').textContent`), /^Reset undone/);
    await a.open('h1');
    assert.match((await atTop(a, 'note-hint-and-reset')).text, /goes on in a paragraph below/);
  });
}

test('with no room for both, the note waits and is still said, and comes when there is room', options, async (t) => {
  const a = await open(t, 390, 16, ARTICLE), high = (/** @type {number} */ height) => a.send(
    'Emulation.setDeviceMetricsOverride', { width: 390, height, deviceScaleFactor: 1, mobile: false });
  a.server.answer({ how: 422, body: { error: `${REASON} ${REASON}` } });
  await a.write(' More');
  await a.rest();
  await a.open('h1');
  await high(300);
  await a.evaluate(`document.querySelector('#draft-error').scrollIntoView({ block: 'center' })`);
  await a.react(300);
  const note = await a.evaluate(NOTE);
  assert.match(note.text, /goes on in a paragraph below/, 'a screen reader still has it');
  assert.equal(note.shown, false, 'it isn’t shown');
  await clear(a, 'note-waits');
  await high(900);
  await a.evaluate('scrollTo(0, 0)');
  assert.ok(await soon(async () => (await a.evaluate(NOTE)).shown), 'it comes back');
  await clear(a, 'note-comes');
});
