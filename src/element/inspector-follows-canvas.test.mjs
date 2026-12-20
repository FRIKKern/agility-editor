// The block form under the canvas shows the selected block's saved words after it is typed in place, and again
// after Undo and Redo: the real <bp-agility> and the real block inspector, joined as the standalone page joins them.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { window } = new JSDOM('<!doctype html><body><aside class="inspector"></aside></body>',
  { pretendToBeVisual: true });
const GLOBALS = ['HTMLElement', 'customElements', 'document', 'window', 'CustomEvent', 'Node', 'Element', 'Event',
  'DOMParser', 'KeyboardEvent', 'MutationObserver'];
const scope = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis));
for (const key of GLOBALS) {
  const saved = Object.getOwnPropertyDescriptor(scope, key);
  scope[key] = window[key];
  after(() => saved ? Object.defineProperty(scope, key, saved) : delete scope[key]);
}
// jsdom has no CSS namespace; the canvas only escapes block ids, which here are plain words.
if (!scope.CSS) {
  scope.CSS = { escape: (/** @type {string} */ id) => id };
  after(() => { delete scope.CSS; });
}
await import('./bp-agility.js');
const { mountBlockInspector } = await import('../chrome/block-inspector-row.js');
after(() => window.close());
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** @param {any} section @param {{ saving?: boolean }} [opts] */
function page(section, { saving = false } = {}) {
  const doc = window.document;
  doc.body.replaceChildren();
  const aside = doc.createElement('aside');
  const host = /** @type {any} */ (doc.createElement('bp-agility'));
  doc.body.append(host, aside);
  host.setAttribute('frame', 'wide');
  host.section = section;
  // As the standalone shell does: each batch starts a save that locks the editor until it ends.
  let busy = false;
  /** @type {((busy: boolean) => void)[]} */ const subscribers = [];
  const setBusy = (/** @type {boolean} */ next) => {
    busy = next;
    host.readOnly = next;
    for (const cb of subscribers) cb(next);
  };
  if (saving) {
    host.addEventListener('bp-agility:ops', () => {
      setBusy(true);
      setTimeout(() => setBusy(false));
    });
  }
  mountBlockInspector(/** @type {any} */ ({
    doc, editor: host, inspector: aside, getDraft: () => ({}), isBusy: () => busy,
    onBusy: (/** @type {(busy: boolean) => void} */ cb) => { subscribers.push(cb); return () => {}; },
  }));
  const field = (/** @type {string} */ name) => /** @type {HTMLTextAreaElement} */ (
    aside.querySelector(`div[data-block-type]:not([hidden]) [name=${name}]`));
  const node = (/** @type {string} */ id) => /** @type {HTMLElement} */ (host.querySelector(`[data-block-id="${id}"]`));
  const box = () => /** @type {HTMLTextAreaElement} */ (host.querySelector('[data-slot="agility-text"]'));
  const press = (/** @type {Element} */ at, /** @type {string} */ key) =>
    at.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  /** Opens the selected block's words in place and types `words` over them. */
  const type = (/** @type {string} */ id, /** @type {string} */ words) => {
    host.focusBlock(id);
    press(node(id), 'Enter');
    const area = box();
    assert.ok(area, `a text box opens on ${id}`);
    area.value = words;
    area.setSelectionRange(words.length, words.length);
    area.dispatchEvent(new window.Event('input', { bubbles: true }));
    return area;
  };
  return { host, field, box, press, type };
}

const quotePage = () => {
  const section = startPage();
  section.blocks[1] = { id: 'p1', type: 'quote', text: 'Earlier', attribution: 'Writer' };
  return section;
};

for (const saving of [false, true]) {
  const when = saving ? ' while each edit saves' : '';

  test('a paragraph typed in place shows in its form, and Undo and Redo bring the form along' + when, async () => {
    const { host, field, press, type } = page(startPage(), { saving });
    const before = host.section.blocks[1].text;
    host.focusBlock('p1');
    assert.equal(field('text').value, before);
    press(type('p1', 'Typed in place'), 'Escape');
    await flush();
    assert.equal(host.section.blocks[1].text, 'Typed in place');
    assert.equal(field('text').value, 'Typed in place', 'after the in-place edit');
    assert.ok(host.undo());
    await flush();
    assert.equal(field('text').value, before, 'after Undo');
    assert.ok(host.redo());
    await flush();
    assert.equal(field('text').value, 'Typed in place', 'after Redo');
  });

  test('a tap from the canvas box into the form saves the words and the form shows them' + when, async () => {
    const { host, field, box, type } = page(startPage(), { saving });
    const doc = window.document;
    // The window keeps focus: a blur from leaving the window would keep the box open.
    doc.hasFocus = () => true;
    type('p1', 'Tapped away');
    field('text').focus();
    await flush();
    assert.equal(box(), null);
    assert.equal(host.section.blocks[1].text, 'Tapped away');
    assert.equal(doc.activeElement, field('text'));
    assert.equal(field('text').value, 'Tapped away', 'the focused field after the blur commit');
  });

  test('a pull quote typed in place shows in its form, and Undo and Redo bring the form along' + when, async () => {
    const { host, field, press, type } = page(quotePage(), { saving });
    host.focusBlock('p1');
    assert.equal(field('quote').value, 'Earlier');
    press(type('p1', 'Said in place'), 'Escape');
    await flush();
    assert.equal(field('quote').value, 'Said in place', 'after the in-place edit');
    assert.ok(host.undo());
    await flush();
    assert.equal(field('quote').value, 'Earlier', 'after Undo');
    assert.ok(host.redo());
    await flush();
    assert.equal(field('quote').value, 'Said in place', 'after Redo');
  });

  test('continuous writing: the title, then the paragraph it leads into, each show in the form' + when, async () => {
    const { host, field, box, press, type } = page(startPage(), { saving });
    press(type('h1', 'A new title'), 'Enter');
    await flush();
    assert.deepEqual(host.selected, ['p1']);
    assert.equal(host.section.blocks[0].heading, 'A new title');
    const area = box();
    assert.ok(area, 'the paragraph opens for writing');
    area.value = 'Then the body';
    area.setSelectionRange(area.value.length, area.value.length);
    area.dispatchEvent(new window.Event('input', { bubbles: true }));
    press(area, 'Enter');
    await flush();
    assert.equal(host.section.blocks[1].text, 'Then the body');
    assert.deepEqual(host.selected, ['p1']);
    assert.equal(field('text').value, 'Then the body', 'the paragraph, written in place');
    // Writing on: the draft below becomes its own paragraph, selected, and its form shows it.
    const next = box();
    assert.ok(next, 'a draft opens below');
    next.value = 'A second thought';
    next.dispatchEvent(new window.Event('input', { bubbles: true }));
    press(next, 'Escape');
    await flush();
    const added = host.section.blocks.find((/** @type {any} */ b) => b.text === 'A second thought');
    assert.ok(added, 'the draft became a paragraph');
    assert.deepEqual(host.selected, [added.id]);
    assert.equal(field('text').value, 'A second thought', 'the added paragraph');
    host.focusBlock('h1');
    await flush();
    assert.equal(field('heading').value, 'A new title', 'the title, selected again');
    assert.ok(host.undo());
    await flush();
    assert.ok(host.undo());
    await flush();
    assert.ok(host.undo());
    await flush();
    host.focusBlock('h1');
    await flush();
    assert.equal(field('heading').value, 'Welcome', 'the title after Undo');
    assert.ok(host.redo());
    await flush();
    host.focusBlock('h1');
    await flush();
    assert.equal(field('heading').value, 'A new title', 'the title after Redo');
  });
}
