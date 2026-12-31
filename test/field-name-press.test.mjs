// A click on a field's name in the panel puts the caret in its box. UI SDK does that, and the form that stands still
// under a press leans on it (src/chrome/inspector-sheet-press.js): most presses that missed a box met its name. So
// this runs UI SDK's own field, not a stand-in, in Agility's own page without a browser.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { startPage } from '../scripts/lib/start-page.mjs';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { mouse } from '../test-support/drawn-page.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document;
for (const key of Object.getOwnPropertyNames(view)) {
  if (/^HTML.*Element$/.test(key)) /** @type {any} */ (globalThis)[key] = view[key];
}
for (const key of ['window', 'document', 'Node', 'Element', 'ShadowRoot', 'MutationObserver', 'NodeFilter',
  'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame']) {
  /** @type {any} */ (globalThis)[key] = view[key];
}
// jsdom has neither form values nor validity for elements of a page's own.
for (const name of ['setFormValue', 'setValidity']) {
  /** @type {any} */ (view).ElementInternals.prototype[name] ??= () => {};
}
/** @type {any} */ (globalThis).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
const bark = new URL('../node_modules/@barkpark/barkui/', import.meta.url);
const requirePart = createRequire(new URL('package.json', bark));
for (const part of ['text-field', 'select']) {
  const { imports } = JSON.parse(readFileSync(new URL(`parts/${part}/part.json`, bark), 'utf8'));
  for (const name of imports) await import(pathToFileURL(requirePart.resolve(name)).href);
}

const PANELS = [{ id: 'block-inspector', mount: mountBlockInspector }];
/** @param {any} t @param {string} id @param {(section: any) => void} [change] */
async function open(t, id, change) {
  const section = startPage();
  change?.(section);
  const me = await own(t, PANELS, /** @type {any} */ ({ section })), hand = mouse(view, quiet);
  me.editor.focusBlock(id);
  await quiet();
  const box = (/** @type {string} */ name) => /** @type {any} */ (doc.querySelector(
    `[data-slot=agility-block-inspector] [data-block-type]:not([hidden]) [name=${name}]`));
  const label = (/** @type {string} */ name) => box(name).closest('ui-field').querySelector('ui-field-label');
  return { ...me, box, label, press: (/** @type {string} */ name) => hand.click(label(name)),
    block: () => me.editor.section.blocks.find((/** @type {any} */ each) => each.id === id),
    async write(/** @type {string} */ name, /** @type {string} */ words) {
      box(name).value = words;
      box(name).dispatchEvent(new view.Event('input', { bubbles: true }));
      await quiet();
    } };
}

test('UI SDK’s own field is what runs here', async (t) => {
  const me = await open(t, 'a1');
  equal(me.label('label').getAttribute('for'), me.box('label').id);
  ok(me.box('label').id);
});

for (const [kind, id, name] of [['text', 'a1', 'label'], ['number', 'h1', 'level'], ['multi-line', 'p1', 'text'],
  ['address', 'a1', 'href']]) {
  test(`${kind}: a click on the name puts the caret in the box`, async (t) => {
    const me = await open(t, id);
    ok(doc.activeElement !== me.box(name));
    await me.press(name);
    equal(doc.activeElement, me.box(name));
  });
}

test('a box that can’t be used stays without the caret', async (t) => {
  const me = await open(t, 'a1');
  me.box('label').disabled = true;
  me.box('label').closest('ui-field').setAttribute('disabled', '');
  await quiet();
  await me.press('label');
  ok(doc.activeElement !== me.box('label'));
});

const TRIGGER = '[aria-label="Link to a heading"][data-slot=select-trigger]';
for (const usable of [true, false]) {
  test(`a choice that ${usable ? 'can be used: a click on the name goes to it' : 'can’t be used: it does nothing'}`,
    async (t) => {
      const me = await open(t, 'a1', (section) => { if (usable) section.blocks[0].anchor = 'top'; });
      const trigger = /** @type {any} */ (doc.querySelector(TRIGGER)), select = trigger.closest('ui-select');
      const was = me.block().href;
      equal(select.hasAttribute('disabled'), !usable);
      // A browser tells an element of the page's own when it can be used again. jsdom doesn't.
      if (usable) select.formDisabledCallback(false);
      await quiet();
      equal(trigger.disabled, !usable);
      await mouse(view, quiet).click(trigger.closest('ui-field').querySelector('ui-field-label'));
      equal(doc.activeElement === trigger, usable);
      equal(trigger.getAttribute('aria-expanded'), 'false', 'it stays closed');
      equal(me.block().href, was);
    });
}

test('two clicks on the name, one right after the other: the caret is in the box after both', async (t) => {
  const me = await open(t, 'a1'), hand = mouse(view, quiet), at = { x: 0, y: 0 };
  for (let press = 0; press < 2; press++) {
    await hand.down(me.label('label'), at);
    /** @type {any} */ (doc.activeElement)?.blur();
    await hand.up(me.label('label'), at);
    equal(doc.activeElement, me.box('label'));
  }
});

// The browser takes the focus from the box as its name goes down, and the edit goes in then. jsdom doesn't by itself.
for (const blurs of [true, false]) {
  test(`the name of the box the caret is in${blurs ? ', which a browser takes the focus from' : ''}`, async (t) => {
    const me = await open(t, 'a1'), hand = mouse(view, quiet), was = me.block().label;
    await me.press('label');
    await me.write('label', 'New words');
    const box = me.box('label'), at = { x: 0, y: 0 };
    box.setSelectionRange(3, 3);
    await hand.down(me.label('label'), at);
    if (blurs) box.blur();
    await quiet();
    await hand.up(me.label('label'), at);
    equal(doc.activeElement, box, 'the same box has the caret again');
    deepEqual([box.value, box.selectionStart, box.selectionEnd], ['New words', 3, 3]);
    equal(me.block().label, blurs ? 'New words' : was);
    // The next letters go on where the caret is.
    box.setRangeText('er', 3, 3, 'end');
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    await me.key('Enter');
    equal(me.block().label, 'Newer words');
  });
}
