// What an author writes, and where they are, when a photo that was on its way lands: their words stay, theirs, letter
// for letter, the photo never takes them from what they turned to, and each block remembers its own old words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { mount, picture, sources, START, url } from '../../test-support/picture-panel.mjs';
import { OLD_CAPTION } from './picture-words.js';
import { STOPPED } from './picture-jobs.js';

/** @param {ReturnType<typeof mount>} i */
function panel(i) {
  const doc = i.window.document;
  const field = (/** @type {string} */ name) => /** @type {HTMLInputElement} */ (doc.querySelector(`[name=${name}]`));
  return {
    field,
    /** Typed letter by letter: the caret is after them, and nothing is applied. */
    write(/** @type {string} */ name, /** @type {string} */ value, caret = value.length) {
      field(name).focus();
      i.type(name, value);
      field(name).setSelectionRange(caret, caret);
    },
    press: (/** @type {string} */ name) => doc.querySelector(`ui-button[aria-label="${name}"] [data-slot=button]`)
      ?.dispatchEvent(new i.window.Event('click')),
    offers: () => [...doc.querySelectorAll('[data-slot=agility-picture-note] ui-button')]
      .filter((button) => !button.hasAttribute('disabled')).map((button) => button.getAttribute('aria-label')),
    at: () => doc.activeElement?.getAttribute('name') ?? doc.activeElement?.localName,
  };
}

test('a caption being typed as the photo lands is the new picture’s, and nothing offers to remove it', async () => {
  const i = mount(), { write, field, offers, press } = panel(i), at = await i.choose(picture(1));
  write('caption', 'At sea ', 3);
  await i.open(at);
  assert.deepEqual(i.calls[0].set, { src: url(picture(1)), alt: '', caption: 'At sea' });
  assert.deepEqual([field('caption').value, field('caption').selectionStart], ['At sea ', 3], 'typing goes on');
  assert.deepEqual(offers(), ['Use the old description']);
  press('Remove caption');
  assert.equal(i.block().caption, 'At sea');
});

test('a description being typed goes in without the spaces around it, and stays as typed in the field', async () => {
  const i = mount(), { write, field } = panel(i), at = await i.choose(picture(1));
  write('alt', '  Harbour at ', 9);
  await i.open(at);
  assert.equal(i.calls[0].set.alt, 'Harbour at');
  assert.deepEqual([field('alt').value, field('alt').selectionStart], ['  Harbour at ', 9]);
});

test('the note about an old caption goes as soon as another is begun', async () => {
  const i = mount(), { write, offers } = panel(i);
  await i.open(await i.choose(picture(1)));
  assert.deepEqual(offers(), ['Use the old description', 'Keep caption', 'Remove caption']);
  write('caption', 'At s');
  assert.deepEqual(offers(), ['Use the old description']);
  write('caption', START[0].caption);
  assert.deepEqual(offers(), ['Use the old description', 'Keep caption', 'Remove caption']);
});

test('pressing Use a web address stops the photo on its way, before a letter is typed', async () => {
  const i = mount(), { press, at } = panel(i);
  i.set(START.map((block) => block.id === 'img' ? { ...block, src: url(picture(9)) } : block));
  const next = await i.choose(picture(1));
  press('Use a web address');
  assert.equal(i.said(), STOPPED);
  await i.open(next);
  assert.deepEqual([sources(i), at()], [[], 'src']);
});

test('a photo that lands takes the focus only from where it was chosen', async () => {
  const stays = mount();
  await stays.open(await stays.choose(picture(1)));
  assert.equal(panel(stays).at(), 'alt', 'the empty description is next');
  const i = mount(), at = await i.choose(picture(1)), { body } = i.window.document;
  body.dispatchEvent(new i.window.Event('pointerdown', { bubbles: true })); // the empty ground, or a preview
  await i.open(at);
  assert.deepEqual([sources(i).length, panel(i).at()], [1, 'body']);
  await i.open(await i.choose(picture(2)));
  assert.equal(panel(i).at(), 'alt', 'the next one chosen is followed again');
});

test('each picture keeps its own old words, also after another one is changed', async () => {
  const i = mount(), { offers, press } = panel(i);
  i.set(START.map((block) => ({ ...block, caption: `By ${block.id}` })));
  await i.open(await i.choose(picture(1)));
  i.select('two');
  await i.open(await i.choose(picture(2)));
  for (const [id, alt] of [['img', START[0].alt], ['two', START[1].alt]]) {
    i.select(id);
    await setTimeout(5);
    assert.deepEqual(offers(), ['Use the old description', 'Keep caption', 'Remove caption'], id);
    press('Use the old description');
    assert.deepEqual([i.block(id).alt, i.block(id).caption], [alt, `By ${id}`]);
  }
  assert.ok(i.window.document.body.textContent.includes(OLD_CAPTION));
});
