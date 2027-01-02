// The frame and the size handles of a chosen block are away while something in it can be written in: the plain text on
// the canvas, and the form "Edit paragraph". Read from the style file apps get, as it stands, on the blocks an app has.
// The selectors are matched without a browser. What is painted in the end is not seen here.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { quiet, view } from '../test-support/held-saves.mjs';

const { document } = view;
/** The selectors of a list, split at the commas outside brackets. @param {string} list */
function selectorsOf(list) {
  const found = [''];
  let depth = 0;
  for (const letter of list) {
    depth += Number(letter === '(') - Number(letter === ')');
    if (letter === ',' && !depth) found.push(''); else found[found.length - 1] += letter;
  }
  return found.map((one) => one.trim());
}

/** Each rule outside an at-rule, its selector joined with those around it, and one declaration. @param {string} css */
function rulesOf(css) {
  const rules = /** @type {[string, string, string][]} */ ([]), open = /** @type {(string | null)[]} */ ([]);
  for (const [, words, mark] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]*)([{};])/g)) {
    const text = words.trim(), around = open.at(-1);
    if (mark === '{') {
      open.push(text.startsWith('@') || around === null ? null : around === undefined ? text
        : selectorsOf(text).map((one) => one.includes('&') ? one.replaceAll('&', `:is(${around})`)
          : `:is(${around}) ${one}`).join());
      continue;
    }
    const [, name, value] = /^([\w-]+)\s*:\s*(.+)$/s.exec(text) ?? [];
    if (name && around) rules.push([around, name, value]);
    if (mark === '}') open.pop();
  }
  return rules;
}
const RULES = rulesOf(readFileSync(new URL(import.meta.resolve('@agility/editor/css')), 'utf8'));

/** The last value a rule gives `node`. Of the rules asked for here, a later one is never weaker than one before it.
 * @param {Element | null} node @param {string[]} names */
const given = (node, ...names) => RULES.filter(([selector, name]) => names.includes(name) && node?.matches(selector))
  .at(-1)?.[2];

test('the frame and the handles are away while the text or the form is open, and back when it closes', async (t) => {
  const [section] = initialPage().sections, main = document.createElement('main');
  section.blocks[1] = /** @type {any} */ ({ id: 'p1', type: 'paragraph', content: { blocks: [{ type: 'paragraph',
    content: [{ type: 'text', text: 'Slanted', marks: [{ type: 'italic' }] }] }] } });
  document.body.replaceChildren(main);
  const { editor, destroy } = await mountAgilityEditor(main, { section });
  t.after(destroy);
  const key = async (/** @type {string} */ name) => {
    document.activeElement?.dispatchEvent(new view.KeyboardEvent('keydown', { key: name, bubbles: true,
      cancelable: true }));
    await quiet();
  };
  const seen = (/** @type {string} */ id) => {
    const block = editor.querySelector(`[data-block-id=${id}]`), handles = [...block.querySelectorAll('[data-resize]')];
    ok(handles.length, 'the block has handles to hide');
    equal(block.getAttribute('aria-selected'), 'true');
    return { frame: !/transparent/.test(given(block, 'border', 'border-color') ?? ''),
      handles: handles.some((handle) => given(handle, 'display') !== 'none') };
  };
  const CHOSEN = { frame: true, handles: true }, WRITING = { frame: false, handles: false };
  for (const [id, box] of [['h1', '[data-slot=agility-text]'], ['p1', '[role=group][aria-label="Edit paragraph"]']]) {
    editor.focusBlock(id);
    await quiet();
    deepEqual(seen(id), CHOSEN, `${id} is chosen`);
    await key('Enter');
    ok(editor.querySelector(`[data-block-id=${id}] ${box}`), `${box} is open`);
    deepEqual(seen(id), WRITING, `${box} is open`);
    await key('Escape');
    equal(editor.querySelector(box), null);
    deepEqual(seen(id), CHOSEN, `${box} is closed`);
  }
});
