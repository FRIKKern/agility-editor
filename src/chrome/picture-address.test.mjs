// An address that waits in Image URL when the author chooses a picture from the computer instead. What they did last
// counts: the picture goes in, the address gives way, and what they write next isn't held up by it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mount, picture, PIXEL, url } from '../../test-support/picture-panel.mjs';

const field = (/** @type {any} */ i, /** @type {string} */ name) =>
  i.field.parentElement.querySelector(`[name=${name}]`);
const enter = (/** @type {any} */ i, /** @type {string} */ name) => field(i, name).dispatchEvent(
  new i.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

test('an address that is wrong gives way to the picture, and the description goes in', async () => {
  const i = mount();
  i.type('src', 'not an address');
  i.type('caption', 'My caption');
  await i.open(await i.choose(PIXEL));
  assert.deepEqual([i.block().src, i.block().caption], [url(PIXEL), 'My caption']);
  assert.doesNotMatch(field(i, 'src').value, /not an address/);
  assert.equal(i.field.hasAttribute('invalid'), false);
  i.type('alt', 'A new boat');
  enter(i, 'alt');
  assert.deepEqual([i.block().src, i.block().alt], [url(PIXEL), 'A new boat']);
});

test('an address written after the file was chosen stays, and the picture is not put in', async () => {
  const i = mount();
  const first = await i.choose(picture(2));
  i.type('src', 'not an address');
  await i.open(first);
  assert.deepEqual([i.block().src, field(i, 'src').value], ['/old.png', 'not an address']);
});
