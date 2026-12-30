// What an author writes, and where they are, when a photo that was on its way lands: their words stay, theirs, letter
// for letter, the photo never takes them from what they turned to, and each block remembers its own old words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mount, picture, sources, START, url } from '../../test-support/picture-panel.mjs';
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

test('pressing Use a web address stops the photo on its way, before a letter is typed', async () => {
  const i = mount(), { press, at } = panel(i);
  i.set(START.map((block) => block.id === 'img' ? { ...block, src: url(picture(9)) } : block));
  const next = await i.choose(picture(1));
  press('Use a web address');
  assert.equal(i.said(), STOPPED);
  await i.open(next);
  assert.deepEqual([sources(i), at()], [[], 'src']);
});
