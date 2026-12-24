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

test('an address that another field held back never takes the picture’s place', async () => {
  const i = mount();
  i.type('alt', '');
  i.type('src', 'https://example.org/other.png');
  enter(i, 'src');
  assert.equal(i.block().src, '/old.png', 'it waits');
  await i.open(await i.choose(PIXEL));
  assert.equal(i.block().src, url(PIXEL));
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

test('so does an address that is kept while another block is chosen, and other words stay', async () => {
  for (const more of [false, true]) {
    const i = mount(), errors = () => i.window.document.querySelector('[data-slot=agility-block-errors]').textContent;
    i.type('src', 'not an address');
    if (more) i.type('caption', 'My caption');
    field(i, 'src').dispatchEvent(new i.window.Event('blur')); // left, it says what is wrong
    const first = await i.choose(PIXEL);
    i.select('two');
    assert.match(errors(), /Your edit to Image URL/);
    await i.open(first);
    assert.equal(i.block().src, url(PIXEL));
    assert.doesNotMatch(errors(), /Image URL/);
    assert.equal(Boolean(errors()), more);
    i.select('img');
    assert.doesNotMatch(field(i, 'src').value, /not an address/);
    assert.equal(field(i, 'caption').value, more ? 'My caption' : 'By the quay');
    assert.equal(i.field.hasAttribute('invalid'), false);
  }
});

test('an address begun after the picture came is kept as ever', async () => {
  const i = mount();
  await i.open(await i.choose(PIXEL));
  /** @type {any} */ (i.field.querySelector('[aria-label="Use a web address"] [data-slot=button]')).click();
  i.type('src', 'not an address');
  i.select('two');
  i.select('img');
  assert.equal(field(i, 'src').value, 'not an address');
});
