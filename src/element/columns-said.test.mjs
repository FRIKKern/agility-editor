// "+ Block" says what it added once, and only when the host has said yes: with ready-made columns, whose first heading
// opens for typing, the editor says it then and the palette says nothing of its own.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { createMockDoc, MockElement, paletteHandles } from '../../test-support/palette-dom.mjs';
import { mount as mountPalette } from '../chrome/palette-mount.js';
import { mount, status } from './text-edit-harness.mjs';

/** The editor with a host that answers when the test says so, and "+ Block" beside it. */
function setup() {
  const { el, doc, details } = mount({ contract: '0.2', frame: 'wide' }, startPage());
  /** @type {{ yes: (value: object) => void, no: (error: Error) => void }} */ let host;
  el.accept = () => new Promise((yes, no) => { host = { yes, no }; });
  /** @type {string[]} */ const said = [];
  const chrome = createMockDoc(), nav = new MockElement('nav', chrome);
  const palette = paletteHandles(mountPalette(/** @type {any} */ ({ doc: chrome, editor: el, nav,
    say: (/** @type {string} */ text) => said.push(text) })));
  el.focusBlock('img');
  palette.click();
  const answer = async (/** @type {boolean} */ ok) => {
    ok ? host.yes({ rev: '2', field_revs: {} }) : host.no(new Error('The page is locked.'));
    for (let i = 0; i < 4; i++) await setImmediate();
  };
  return { el, doc, details, palette, said, answer };
}

for (const id of ['two-columns', 'three-columns', 'quote', 'heading', 'paragraph']) {
  test(`${id}: nothing is said before the host has answered, and after a no only the refusal`, async () => {
    const { el, palette, said, answer } = setup(), before = el.section;
    palette.press(id);
    await setImmediate();
    assert.deepEqual(said, [], 'the host has not answered');
    await answer(false);
    assert.deepEqual(el.section, before);
    assert.deepEqual(said, []);
    assert.match(status(el).textContent, /^Could not add .+ The page is locked\.$/);
  });

  test(`${id}: said once after a yes`, async () => {
    const { el, palette, said, answer } = setup(), { length } = el.section.blocks;
    palette.press(id);
    await answer(true);
    assert.ok(el.section.blocks.length > length);
    const heard = [...said, status(el)?.textContent ?? '',
      el.querySelector('[data-slot="agility-text"]')?.getAttribute('aria-description') ?? ''];
    assert.equal(heard.join(' ').split('Added ').length - 1, 1, JSON.stringify(heard));
  });
}
