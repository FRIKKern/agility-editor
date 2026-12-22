// + Block beside the real editor and the real shell, over a small stand-in document: an author has just written in the
// first paragraph, and that save is held until the test answers it.
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { mount as mountPalette } from '../src/chrome/palette-mount.js';
import { bootStandalone } from '../src/chrome/standalone-shell.js';
import { box, flush, key, mount } from '../src/element/text-edit-harness.mjs';
import { createMockDoc, MockElement, paletteHandles } from './palette-dom.mjs';
import { madeParts, standaloneFixture } from './standalone-shell.mjs';

/** Holds the next request, and gives what answers it. */
export function pendingSave(fetch) {
  /** @type {{ complete?: (response: Response) => void }} */
  const saved = {};
  const pending = new Promise(resolve => { saved.complete = resolve; });
  fetch.mock.mockImplementationOnce(() => pending);
  assert.ok(saved.complete);
  return saved.complete;
}

/** @param {import('node:test').TestContext} t */
export async function writing(t, enter = false, section = null) {
  const { doc: page, editor, elements, initial, fetch } = standaloneFixture(t);
  const made = madeParts(page);
  if (section) initial.section = section;
  const { el, doc, details } = mount({ frame: 'wide' }, initial.section);
  for (const name of ['section', 'rev', 'readOnly', 'selected', 'frame']) {
    Object.defineProperty(editor, name, { get: () => el[name], set: value => { el[name] = value; } });
  }
  for (const name of ['toggleAttribute', 'setAttribute', 'removeAttribute', 'getAttribute', 'hasAttribute']) {
    editor[name] = el[name].bind(el);
  }
  Object.assign(editor, { apply: el.apply.bind(el), focusBlock: el.focusBlock.bind(el) });
  el.addEventListener('bp-agility:ops', () => editor.dispatchEvent(new Event('bp-agility:ops')));
  const chrome = createMockDoc(), nav = new MockElement('nav', chrome);
  /** @type {{ palette?: ReturnType<typeof paletteHandles> }} */
  const panels = {};
  await bootStandalone(editor, [{ id: 'block-palette', mount(ctx) {
    panels.palette = paletteHandles(mountPalette(/** @type {any} */ ({ ...ctx, doc: chrome, nav })));
  } }]);
  const { palette } = panels;
  assert.ok(palette);
  el.focusBlock('p1');
  key(doc.activeElement, 'Enter');
  const area = box(el, 'p1');
  area.value = 'Edited before adding';
  const complete = pendingSave(fetch);
  area.setSelectionRange(area.value.length, area.value.length);
  if (enter) key(area, 'Enter');
  else area.blur();
  await flush();
  assert.equal(editor.readOnly, true);
  assert.equal(el.section.blocks[1].text, area.value);
  const typed = el.section;
  const finish = async (success = true) => {
    complete(success ? Response.json({ section: typed, rev: '2' }) : new Response('', { status: 500 }));
    await setImmediate();
    await setImmediate();
  };
  return { el, doc, details, palette, finish, typed, initial, fetch, elements, made };
}
