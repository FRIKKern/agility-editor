// An app that keeps the words itself hears each change of an open text (docs/SEAMS.md, seam 4).
import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const { window } = new JSDOM('<main></main>', { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser,
  CSS: { escape: (/** @type {string} */ id) => id } });
document.hasFocus = () => true;
// The element on its own: `@agility/editor` registers it only as it mounts a workspace.
await import('@agility/editor/element');
const { mountAgilityEditor } = await import('@agility/editor');
const { createM1Page } = await import('../src/model/m1-page.js');
const host = /** @type {HTMLElement} */ (document.querySelector('main'));
const later = () => new Promise((done) => { setTimeout(done, 5); });

const P2 = { id: 'p2', type: 'paragraph', text: 'Second paragraph' };
function page() {
  const section = /** @type {any} */ (createM1Page());
  section._rev = '7';
  section.blocks.find((/** @type {any} */ { id }) => id === 'p1').text = 'First paragraph';
  section.blocks.push(structuredClone(P2));
  for (const frame of Object.values(section.layout.frames)) {
    if (frame.places) frame.places.p2 = { area: [40, 1, 42, 9] };
  }
  return section;
}

/** An editor on its own, and all it tells its app. @param {any} t @param {Record<string, string>} [attrs] */
function open(t, attrs = {}) {
  const editor = /** @type {any} */ (document.createElement('bp-agility'));
  for (const [name, value] of Object.entries(attrs)) editor.setAttribute(name, value);
  /** @type {[string, any][]} */ const heard = [];
  for (const name of ['select', 'ops', 'error', 'text']) {
    document.addEventListener(`bp-agility:${name}`, hear);
  }
  function hear(/** @type {any} */ ev) {
    if (ev.target === editor) heard.push([ev.type.slice(11), structuredClone(ev.detail)]);
  }
  host.append(editor);
  editor.section = page();
  t.after(() => editor.remove());
  const get = (/** @type {string} */ what) => /** @type {any} */ (editor.querySelector(what));
  const key = (/** @type {any} */ at, /** @type {string} */ name, more = {}) => at.dispatchEvent(
    new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, composed: true, ...more }));
  return { editor, heard, get, key,
    told: (/** @type {string} */ name) => heard.filter(([each]) => each === name).map(([, detail]) => detail),
    words: (/** @type {string} */ id) => editor.section.blocks.find((/** @type {any} */ b) => b.id === id)?.text,
    box: () => get('[data-slot=agility-text]'),
    write(/** @type {string} */ id) {
      assert.ok(editor.focusBlock(id));
      key(get(`[data-block-id=${id}]`), 'Enter');
      return get(`[data-block-id=${id}] [data-slot=agility-text]`);
    },
    type(/** @type {any} */ box, /** @type {string} */ text, more = {}) {
      box.value = text;
      box.dispatchEvent(new window.InputEvent('input', { bubbles: true, ...more }));
    },
    button: (/** @type {string} */ name) => get(`ui-button[aria-label="${name}"] [data-slot=button]`) };
}

test('each change in an open text is told before it is saved, and crosses a shadow root', (t) => {
  const { write, type, told, words, heard, box, get, key } = open(t);
  heard.length = 0;
  type(write('p1'), 'F');
  type(box(), 'Fi ');
  type(box(), 'Fi ');
  assert.deepEqual(told('text'), [{ id: 'p1', field: 'text', text: 'F' }, { id: 'p1', field: 'text', text: 'Fi ' }]);
  assert.equal(words('p1'), 'First paragraph');
  assert.deepEqual(told('ops'), []);
  key(box(), 'Escape');
  heard.length = 0;
  type(write('h1'), 'Title');
  assert.deepEqual(told('text'), [{ id: 'h1', field: 'heading', text: 'Title' }]);
  let composed;
  document.addEventListener('bp-agility:text', (ev) => { ({ composed } = ev); }, { once: true });
  type(get('[data-slot=agility-text]'), 'Titles');
  assert.equal(composed, true);
});

test('a button, a caption and a quote tell their own field', async (t) => {
  const { editor, write, type, told } = open(t), { section } = editor;
  section.blocks.push({ id: 'q1', type: 'quote', text: 'Said' });
  for (const { places } of Object.values(section.layout.frames)) if (places) places.q1 = { area: [44, 1, 46, 9] };
  editor.section = section;
  for (const id of ['a1', 'img', 'q1']) {
    type(write(id), 'New');
    await later(); // the one before is finished
  }
  assert.deepEqual(told('text').map(({ id, field }) => [id, field]),
    [['a1', 'label'], ['img', 'caption'], ['q1', 'quote']]);
});

test('a new paragraph has no id yet, and is told with the block it comes after', (t) => {
  const { write, type, told, box, key } = open(t);
  write('p1');
  box().setSelectionRange(15, 15);
  key(box(), 'Enter');
  type(box(), 'Below');
  assert.deepEqual(told('text'), [{ id: null, after: 'p1', field: 'text', text: 'Below' }]);
});

test('a composed letter is told once, when it is finished', async (t) => {
  const { write, type, told } = open(t), box = write('p1');
  const compose = (/** @type {string} */ kind) =>
    box.dispatchEvent(new window.CompositionEvent(`composition${kind}`, { bubbles: true }));
  compose('start');
  type(box, '´', { isComposing: true });
  type(box, 'é', { isComposing: true });
  assert.deepEqual(told('text'), []);
  compose('end');
  await later();
  assert.deepEqual(told('text'), [{ id: 'p1', field: 'text', text: 'é' }]);
});

test('“Edit paragraph” tells the words with their marks, also when only a mark changes', async (t) => {
  const app = await mountAgilityEditor(host, { section: page() });
  t.after(app.destroy);
  /** @type {any[]} */ const told = [];
  app.editor.addEventListener('bp-agility:text', (ev) => told.push(/** @type {any} */ (ev).detail));
  const press = (/** @type {string} */ name) => /** @type {any} */ (host.querySelector(
    `ui-button[aria-label="${name}"] [data-slot=button]`)).click();
  app.editor.focusBlock('p1');
  press('Edit paragraph');
  const box = /** @type {any} */ (host.querySelector('[aria-label="Edit paragraph"] textarea'));
  box.value = 'First words';
  box.dispatchEvent(new window.InputEvent('input', { bubbles: true }));
  assert.equal(told.length, 1);
  assert.deepEqual([told[0].id, told[0].field, told[0].text], ['p1', 'text', 'First words']);
  box.setSelectionRange(0, 5);
  press('Italic');
  assert.equal(told.length, 2);
  assert.equal(told[1].text, 'First words');
  assert.match(JSON.stringify(told[1].content), /italic/);
});

test('the address in “Edit paragraph” is no word until Apply link, and Cancel tells nothing', async (t) => {
  const app = await mountAgilityEditor(host, { section: page() });
  t.after(app.destroy);
  /** @type {any[]} */ const told = [];
  app.editor.addEventListener('bp-agility:text', (ev) => told.push(/** @type {any} */ (ev).detail));
  const press = (/** @type {string} */ name) => /** @type {any} */ (host.querySelector(
    `ui-button[aria-label="${name}"] [data-slot=button]`)).click();
  app.editor.focusBlock('p1');
  press('Edit paragraph');
  const form = /** @type {any} */ (host.querySelector('[aria-label="Edit paragraph"][role=group]'));
  const write = (/** @type {any} */ box, /** @type {string} */ text) => {
    box.value = text;
    box.dispatchEvent(new window.InputEvent('input', { bubbles: true }));
  };
  // The address first: the words are as they were.
  write(form.querySelector('input'), 'https://example.org/');
  form.querySelector('textarea').click();
  form.querySelector('input').dispatchEvent(new window.CompositionEvent('compositionend', { bubbles: true }));
  await later();
  assert.deepEqual(told, []);
  write(form.querySelector('textarea'), 'First words');
  assert.equal(told.length, 1);
  write(form.querySelector('input'), 'https://example.org/there');
  assert.equal(told.length, 1);
  press('Cancel paragraph');
  await later();
  assert.equal(told.length, 1);
  assert.equal(app.editor.section.blocks.find((/** @type {any} */ { id }) => id === 'p1').text, 'First paragraph');
});

const { mountBlockInspector } = await import('../src/chrome/block-inspector-row.js');
const { portableParagraph } = await import('../src/model/paragraph-runs.js');
const { mouse } = await import('../test-support/drawn-page.mjs');

/** From the panel's field straight to a mark in the form. @param {import('node:test').TestContext} t */
async function paragraph(t) {
  const app = await mountAgilityEditor(host, { section: page() });
  const { editor } = app, aside = host.appendChild(document.createElement('aside'));
  t.after(() => { app.destroy(); aside.remove(); });
  // jsdom has no style for the panel's ::before.
  const style = window.getComputedStyle.bind(window);
  t.mock.method(window, 'getComputedStyle', el => style(el));
  mountBlockInspector({ doc: document, editor, inspector: aside, getDraft: () => null });
  const told = [];
  editor.addEventListener('bp-agility:text', ev => told.push(ev.detail));
  const button = name => host.querySelector(`ui-button[aria-label="${name}"] [data-slot=button]`);
  editor.focusBlock('p1');
  button('Edit paragraph').click();
  const form = editor.querySelector('[aria-label="Edit paragraph"][role=group]');
  const box = form.querySelector('textarea');
  const write = (at, value) => {
    at.focus();
    at.value = value;
    at.dispatchEvent(new window.InputEvent('input', { bubbles: true }));
  };
  const press = (name, newer) => {
    box.setSelectionRange(0, 5);
    if (newer) write(aside.querySelector('textarea[name=text]'), newer);
    const at = button(name), { send } = mouse(window, later), point = { x: 1, y: 1 };
    at.tabIndex = 0;
    send(at, 'pointerdown', point, { buttons: 1 });
    at.focus();
    send(at, 'pointerup', point);
    at.click();
  };
  return { told, box, form, press, write, cancel: () => button('Cancel paragraph').click() };
}

for (const name of ['Italic', 'Apply link']) {
  test(`${name} tells the app once, on the newer words waiting in the panel`, async t => {
    const { told, box, form, press, write } = await paragraph(t);
    const href = 'https://example.org/trips';
    if (name === 'Apply link') write(form.querySelector('input'), href);
    press(name, 'First trip');
    await later();
    assert.equal(box.value, 'First trip');
    assert.equal(form.lastElementChild.textContent, name === 'Italic' ? 'Italics applied.' : 'Link applied.');
    const mark = name === 'Italic' ? { italic: true } : { href };
    assert.deepEqual(told, [{ id: 'p1', field: 'text', text: 'First trip',
      content: portableParagraph([{ text: 'First', ...mark }, { text: ' trip' }]) }]);
    // Taking the mark away is a change too, even though the form now matches the page.
    if (name === 'Apply link') write(form.querySelector('input'), '');
    press(name);
    await later();
    assert.equal(told.length, 2);
    assert.deepEqual(told[1].content, portableParagraph([{ text: 'First trip' }]));
  });
}

test('no mark is told when the selected words are gone from the newer paragraph', async t => {
  const { told, box, press, write } = await paragraph(t);
  write(box, 'First trip');
  press('Italic', 'Another trip');
  await later();
  assert.equal(box.value, 'Another trip');
  assert.deepEqual(told.map(event => event.text), ['First trip']);
  box.click(); // Going back to select words is not an edit either.
  assert.equal(told.length, 1);
});

for (const newer of ['', 'First trip']) {
  test(`Cancel right after Italic tells only a mark already made (${newer || 'no waiting words'})`, async t => {
    const { told, form, press, cancel } = await paragraph(t);
    press('Italic', newer);
    cancel();
    await later();
    assert.equal(form.isConnected, false);
    if (newer) assert.deepEqual(told, []);
    else assert.deepEqual(told, [{ id: 'p1', field: 'text', text: 'First paragraph',
      content: portableParagraph([{ text: 'First', italic: true }, { text: ' paragraph' }]) }]);
  });
}
