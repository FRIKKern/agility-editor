// A field's whole way through the door for somebody else's change (docs/SEAMS.md, seam 4): made by one author, taken by
// another, saved, and undone. And what SEAMS.md says of the presses and the letters that no answer covers.
import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const { window } = new JSDOM('<main></main><main></main>', { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser,
  CSS: { escape: (/** @type {string} */ id) => id } });
document.hasFocus = () => true;
await import('@agility/editor/element');
const { mountAgilityEditor } = await import('@agility/editor');
const { createM1Page } = await import('../src/model/m1-page.js');
const [HERE, THERE] = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('main')]);
const later = () => new Promise((done) => { setTimeout(done, 5); });

const FIELD = { name: 'intro', title: 'Intro', type: /** @type {const} */ ('text') };
const OWN = { name: 'own', title: 'Own', type: /** @type {const} */ ('text') };
const BIND = { op: 'set-block-binding', id: 'p1', field: 'intro', mode: 'text' };
/** What "New field" on a paragraph tells of (src/chrome/field-flow.js, create), and its Undo. */
const MADE = [BIND,
  { op: 'field-value', id: 'p1', name: 'intro', own: true, before: {}, after: { value: 'Hello', created: FIELD } }];
const UNMADE = [
  { op: 'field-value', id: 'p1', name: 'intro', own: true, before: { value: 'Hello', created: FIELD }, after: {} },
  { op: 'clear-block-binding', id: 'p1' }];

function page() {
  const section = /** @type {any} */ (createM1Page());
  section._rev = '7';
  section.blocks.find((/** @type {any} */ { id }) => id === 'p1').text = 'First paragraph';
  section.blocks.push({ id: 'p2', type: 'paragraph', text: 'Second paragraph' });
  for (const frame of Object.values(section.layout.frames)) {
    if (frame.places) frame.places.p2 = { area: [40, 1, 42, 9] };
  }
  return section;
}
const names = (/** @type {any} */ list) => list?.map((/** @type {any} */ { name }) => name);
const block = (/** @type {any} */ section, /** @type {string} */ id) =>
  section.blocks.find((/** @type {any} */ each) => each.id === id);

/** An app that saves the page itself. @param {any} t @param {HTMLElement} [container] @param {any[]} [fields] */
async function mount(t, container = HERE, fields = []) {
  const app = await mountAgilityEditor(container, { section: page(), fields, values: {} });
  t.after(app.destroy);
  const editor = /** @type {any} */ (app.editor);
  const find = (/** @type {string} */ what) => /** @type {any} */ (container.querySelector(what));
  /** @type {any[]} */ const told = [];
  editor.addEventListener('bp-agility:ops', (/** @type {any} */ ev) => { told.push(structuredClone(ev.detail.ops)); });
  return { app, editor, told,
    button: (/** @type {string} */ name) => find(`ui-button[aria-label="${name}"] [data-slot=button]`),
    /** "New field" on a block, as an author makes one. @param {string} id @param {string} name */
    async make(id, name) {
      editor.select([id]);
      for (const [label, words] of [['Field name', name], ['Field title', name]]) {
        const input = find(`[aria-label="${label}"]`);
        input.value = words;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      find('ui-button[aria-label="Add field and fill this block"] [data-slot=button]').click();
      await later();
    } };
}
let count = 0;
const receive = (/** @type {any} */ editor, /** @type {any} */ patch) =>
  editor.receive({ prevRev: editor.rev, rev: `theirs-${++count}`, actor: 'Kari', patch });
/** @param {any} app @param {string[]} fields @param {string | undefined} value */
async function saves(app, fields, value) {
  const saved = /** @type {any} */ (await app.save());
  assert.deepEqual(names(saved.fields), fields);
  assert.equal(saved.values.intro, value);
  assert.equal(block(saved.section, 'p1').binding?.field, value && 'intro');
}

test('a field that somebody else made is saved, and the author’s own next field leaves it there', async (t) => {
  const { app, editor, make, button } = await mount(t);
  editor.select(['p1']);
  assert.equal(receive(editor, MADE).ok, true);
  await later();
  assert.ok(button('Edit paragraph'), 'the panel can edit it');
  await saves(app, ['intro'], 'Hello');
  await make('p2', 'mine');
  assert.deepEqual(names(editor.fields), ['intro', 'mine']);
  await saves(app, ['intro', 'mine'], 'Hello');
});

test('the one who took a field can undo it and redo it, and each is saved', async (t) => {
  const { app, editor } = await mount(t, HERE, [OWN]);
  assert.equal(receive(editor, MADE).ok, true);
  assert.equal(editor.undo(), true);
  await later();
  assert.deepEqual(names(editor.fields), ['own']);
  await saves(app, ['own'], undefined);
  assert.equal(editor.redo(), true);
  await later();
  assert.deepEqual(names(editor.fields), ['own', 'intro']);
  await saves(app, ['own', 'intro'], 'Hello');
});

test('an Undo by the one who made the field takes it out here too', async (t) => {
  const { app, editor } = await mount(t, HERE, [OWN]);
  assert.equal(receive(editor, MADE).ok, true);
  assert.equal(receive(editor, UNMADE).ok, true);
  assert.deepEqual(names(editor.fields), ['own']);
  await saves(app, ['own'], undefined);
});

test('the whole way: “New field” in one editor, into another, and its Undo after it', async (t) => {
  const kari = await mount(t, THERE), here = await mount(t);
  await kari.make('p1', 'intro');
  assert.equal(kari.told.length, 1);
  assert.equal(receive(here.editor, kari.told[0]).ok, true);
  await saves(here.app, ['intro'], 'First paragraph');
  kari.editor.undo();
  await later();
  assert.equal(kari.told.length, 2);
  assert.equal(receive(here.editor, kari.told[1]).ok, true);
  await saves(here.app, [], undefined);
  const [mine, theirs] = [await here.app.save(), await kari.app.save()].map((/** @type {any} */ all) => all);
  assert.deepEqual([mine.section.blocks, mine.fields, mine.values],
    [theirs.section.blocks, theirs.fields, theirs.values]);
});

test('a field that the app has listed already stands once', async (t) => {
  const { app, editor } = await mount(t);
  editor.fields = [{ ...FIELD }];
  assert.equal(receive(editor, MADE).ok, true);
  assert.deepEqual(names(editor.fields), ['intro']);
  await saves(app, ['intro'], 'Hello');
});

test('a field that isn’t in the ops is refused, and nothing is changed', async (t) => {
  const kari = await mount(t, THERE), here = await mount(t);
  await kari.make('h1', 'top');
  const [ops] = kari.told;
  assert.deepEqual(ops.map((/** @type {any} */ { op }) => op), ['set-block-binding'], 'a heading’s field isn’t told');
  const { editor } = here, before = structuredClone([editor.section, editor.fields, editor.values, editor.rev]);
  const answer = receive(editor, ops);
  assert.deepEqual([answer.ok, answer.reason, answer.next], [false, 'invalid', 'reload']);
  assert.match(answer.message, /“top”/);
  assert.deepEqual([editor.section, editor.fields, editor.values, editor.rev], before);
});

test('a field that the app lists first is taken without being in the ops, and is saved', async (t) => {
  const { app, editor } = await mount(t);
  editor.fields = [{ ...FIELD }];
  assert.equal(receive(editor, BIND).ok, true);
  const saved = /** @type {any} */ (await app.save());
  assert.deepEqual(names(saved.fields), ['intro']);
});

/** An editor on its own. @param {any} t @param {Record<string, string>} attrs @param {any} [accept] */
function open(t, attrs = {}, accept = undefined) {
  const editor = /** @type {any} */ (document.createElement('bp-agility'));
  for (const [name, value] of Object.entries(attrs)) editor.setAttribute(name, value);
  HERE.append(editor);
  t.after(() => editor.remove());
  editor.section = page();
  if (accept) editor.accept = accept;
  /** @type {string[]} */ const heard = [];
  for (const name of ['ops', 'undo-request']) editor.addEventListener(`bp-agility:${name}`, () => heard.push(name));
  const key = (/** @type {any} */ at, /** @type {string} */ name) => at.dispatchEvent(
    new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, composed: true }));
  const box = () => editor.querySelector('[data-slot=agility-text]');
  return { editor, heard, key, box,
    /** @param {string} text */
    write(text) {
      if (!box()) {
        assert.ok(editor.focusBlock('p1'));
        key(editor.querySelector('[data-block-id=p1]'), 'Enter');
      }
      box().value = text;
      box().dispatchEvent(new window.InputEvent('input', { bubbles: true }));
    },
    undo: () => editor.querySelector('ui-button[aria-label="Undo"] [data-slot=button]').click() };
}

test('without a list of fields: a new one comes in, and nothing else is shown as missing', (t) => {
  const { editor } = open(t), section = page();
  block(section, 'p2').binding = { field: 'own', mode: 'text' };
  Object.assign(editor, { section, values: { own: 'Mine' } });
  const shown = () => editor.querySelector('[data-block-id=p2]').textContent;
  const before = shown();
  assert.equal(receive(editor, MADE).ok, true);
  assert.equal(shown(), before);
  assert.deepEqual(names(editor.fields), ['own', 'intro']);
});

test('without a list of fields: the Undo of a field made elsewhere is taken whole', (t) => {
  const { editor } = open(t), section = page();
  block(section, 'p1').binding = { field: 'intro', mode: 'text' };
  Object.assign(editor, { section, values: { intro: 'Hello' } });
  assert.equal(receive(editor, UNMADE).ok, true);
  assert.equal(block(editor.section, 'p1').binding, undefined);
  assert.equal(editor.values.intro, undefined);
  assert.equal(editor.fields, undefined);
});

/** Words on their way, then the press, and then more letters. @param {any} t @param {Record<string, string>} attrs */
function pressThenWrite(t, attrs) {
  /** @type {{ yes: (answer: any) => void, no: (error: Error) => void }[]} */ const asked = [];
  const all = open(t, { 'app-undo': '', ...attrs }, () => new Promise((yes, no) => { asked.push({ yes, no }); }));
  all.write('Written');
  all.key(all.box(), 'Escape');
  all.undo();
  all.write('Written and more');
  assert.equal(asked.length, 1);
  return { ...all, asked };
}

test('app-undo: letters written after the press stand unsent in the open text when the app is asked', async (t) => {
  const { asked, heard, box } = pressThenWrite(t, {});
  asked[0].yes({ rev: '8' });
  await later();
  assert.deepEqual(heard, ['ops', 'undo-request']);
  assert.equal(asked.length, 1);
  assert.equal(box().value, 'Written and more');
});

test('app-undo: after a no, letters written after the press stand unsent, and the press is dropped: 0.2', async (t) => {
  const { asked, heard, box } = pressThenWrite(t, { contract: '0.2' });
  asked[0].no(new Error('Not today'));
  await later();
  assert.deepEqual(heard, []);
  assert.equal(asked.length, 1);
  assert.equal(box().value, 'Written and more');
});

test('app-undo: a change handed over in undo-request can be told saving, and is taken right after', async (t) => {
  const { editor, write, undo } = open(t, { 'app-undo': '' }, () => ({ rev: '8' }));
  const theirs = { prevRev: '8', rev: '9', actor: 'Kari',
    patch: { op: 'patch-block', id: 'h1', set: { heading: 'Theirs' } } };
  /** @type {any[]} */ const answers = [];
  editor.addEventListener('bp-agility:undo-request', () => { answers.push(editor.receive(theirs)); });
  write('Written');
  undo();
  await later();
  assert.deepEqual(answers.map(({ reason, next }) => [reason, next]), [['saving', 'later']]);
  assert.equal(editor.receive(theirs).ok, true);
});
