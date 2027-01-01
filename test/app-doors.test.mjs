// The three ways in for an app that embeds <bp-agility> (docs/SEAMS.md, seam 4): somebody else's saved change, each
// letter as it is written, and Undo left to the app.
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
const { publishApp } = await import('../src/element/publish-app.js');
const { STANDALONE_HISTORY } = await import('../src/history/stack.js');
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
  for (const name of ['select', 'ops', 'error', 'text', 'undo-request']) {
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

const patch = (id = 'p2', text = 'Theirs') => ({ op: 'patch-block', id, set: { text } });
const change = (more = {}) => ({ prevRev: '7', rev: '8', actor: 'Kari', patch: patch(), ...more });

test('receive puts a saved change in, and the app is not asked to save it', (t) => {
  const { editor, heard, words, told, get } = open(t);
  editor.select(['p2']);
  heard.length = 0;
  assert.deepEqual(editor.receive(change()), { ok: true, rev: '8' });
  assert.equal(words('p2'), 'Theirs');
  assert.match(get('[data-block-id=p2]').textContent, /Theirs/);
  assert.equal(editor.rev, '8');
  assert.deepEqual(told('ops'), []);
  assert.deepEqual(told('select'), [{ ids: ['p2'] }], 'what stands beside the page reads the block again');
  const both = change({ prevRev: '8', rev: '9', patch: [patch('p1', 'A'), patch('p2', 'B')] });
  assert.equal(editor.receive(both).ok, true);
  assert.deepEqual([words('p1'), words('p2')], ['A', 'B']);
});

test('a chosen block that somebody deleted is no longer chosen', (t) => {
  const { editor } = open(t);
  editor.select(['p2']);
  assert.equal(editor.receive(change({ patch: { op: 'remove-block', id: 'p2' } })).ok, true);
  assert.deepEqual(editor.selected, []);
});

/** @type {[string, string, (at: ReturnType<typeof open>) => any][]} */
const REFUSED = [
  ['revision', 'reload', () => change({ prevRev: '6' })],
  ['locked', 'later', ({ editor }) => { editor.readOnly = true; return change(); }],
  ['saving', 'later', ({ editor }) => { editor.setAttribute('draft-saving', 'save'); return change(); }],
  ['saving', 'later', ({ editor }) => {
    editor.accept = () => new Promise(() => {});
    assert.ok(editor.apply(patch('p1', 'Mine')));
    return change();
  }],
  ['moving', 'later', ({ editor, key, get }) => {
    editor.focusBlock('p1');
    key(get('[data-block-id=p1]'), ' ');
    return change();
  }],
  ['moving', 'later', ({ get }) => {
    get('[data-block-id=p1]').dispatchEvent(Object.assign(new window.MouseEvent('pointerdown', { bubbles: true,
      button: 0 }), { pointerId: 1, isPrimary: true }));
    return change();
  }],
  ['writing', 'later', ({ write, type }) => { type(write('p2'), 'Half a'); return change(); }],
  ['writing', 'later', ({ get }) => {
    const own = document.createElement('div');
    own.dataset.agilityUnsaved = 'false';
    get('[data-slot=agility-canvas]').append(own);
    return change();
  }],
  ['invalid', 'reload', () => change({ patch: patch('gone') })],
  ['invalid', 'reload', () => change({ patch: [patch('p1', 'Half of it'), patch('gone')] })],
  ['invalid', 'reload', () => change({ patch: [] })],
  ['invalid', 'reload', () => change({ rev: '7' })],
  ['invalid', 'reload', () => undefined],
  ['stored-page', 'reload', ({ editor }) => {
    publishApp(/** @type {any} */ ({ store: {}, editor }));
    return change();
  }],
];
for (const [at, [reason, next, make]] of REFUSED.entries()) {
  test(`receive says ${reason} (${at}), and nothing of the change is in the page`, (t) => {
    const all = open(t), edit = make(all), { editor } = all;
    const before = editor.section, { rev } = editor, box = all.box(), value = box?.value;
    const { message, ...answer } = editor.receive(edit);
    assert.deepEqual(answer, { ok: false, reason, next, rev });
    assert.equal(Boolean(message), reason === 'invalid');
    assert.deepEqual(editor.section, before);
    assert.equal(editor.rev, rev);
    assert.equal(all.box(), box);
    assert.equal(box?.value, value);
  });
}

test('receive says no-page before there is one', (t) => {
  const { editor } = open(t);
  editor.section = null;
  assert.equal(editor.receive(change()).reason, 'no-page');
});

test('a change that comes while a save is on its way fits, or not, once the answer has come', async (t) => {
  const { editor, words } = open(t);
  /** @type {(rev: string) => void} */ let answer = () => {};
  editor.accept = () => new Promise((done) => { answer = (rev) => done({ rev }); });
  editor.apply(patch('p1', 'Mine'));
  assert.equal(editor.receive(change({ prevRev: '8', rev: '9' })).reason, 'saving');
  answer('8');
  await later();
  assert.equal(words('p1'), 'Mine');
  assert.equal(editor.receive(change()).reason, 'revision', 'made on the page before the save');
  assert.deepEqual(editor.receive(change({ prevRev: '8', rev: '9' })), { ok: true, rev: '9' });
  assert.deepEqual([words('p1'), words('p2')], ['Mine', 'Theirs']);
  assert.ok(editor.apply(patch('p1', 'Mine again')), 'the next step goes by the new revision');
});

test('a change to the open text waits for the words in it, and goes in once they are saved', async (t) => {
  const { editor, write, type, key, words, box } = open(t);
  type(write('p2'), 'My own words');
  assert.equal(editor.receive(change()).reason, 'writing');
  key(box(), 'Escape');
  await later();
  assert.equal(words('p2'), 'My own words');
  assert.equal(editor.rev, '8', 'a number of the editor’s own');
  assert.equal(editor.receive(change({ prevRev: '8', rev: '9' })).reason, 'saving', 'and not the page somebody saved');
  editor.rev = '8';
  assert.equal(editor.receive(change()).reason, 'revision', 'their change was made on the page before');
  assert.equal(editor.receive(change({ prevRev: '8', rev: '9' })).ok, true);
});

test('somebody else’s new value of a field is in the page, and in values', (t) => {
  const { editor, get } = open(t), section = page(), name = 'seo.title';
  section.blocks.find((/** @type {any} */ { id }) => id === 'p2').binding = { field: name, mode: 'text' };
  Object.assign(editor, { section, fields: [{ name, title: 'Title', type: 'text' }], values: { seo: { title: 'A' } } });
  const op = { op: 'field-value', id: 'p2', name, own: true, before: { value: 'A' }, after: { value: 'B' } };
  assert.equal(editor.receive(change({ patch: op })).ok, true);
  assert.deepEqual(editor.values, { seo: { title: 'B' } });
  assert.match(get('[data-block-id=p2]').textContent, /B/);
});

/** A letter where the caret is, wherever that is now. @param {ReturnType<typeof open>} at @param {string} letter */
function press({ type }, letter) {
  const box = /** @type {any} */ (document.activeElement);
  assert.equal(box.localName, 'textarea', 'the caret is in a text');
  const at = box.selectionStart;
  type(box, box.value.slice(0, at) + letter + box.value.slice(at));
  box.setSelectionRange(at + 1, at + 1);
}

for (const text of ['First paragraph', 'Half a sen']) {
  test(`a change to another block loses no letter of the open text, which has “${text}”`, async (t) => {
    const all = open(t), { editor, write, type, key, words, box } = all, mine = write('p1');
    if (mine.value !== text) type(mine, text);
    mine.setSelectionRange(4, 4);
    assert.equal(editor.receive(change({ patch: patch('p1') })).reason, 'writing', 'its own block waits');
    press(all, 'x');
    assert.equal(editor.receive(change()).ok, true);
    await later();
    press(all, 'y');
    const heading = { op: 'patch-block', id: 'h1', set: { heading: 'Theirs' } };
    assert.equal(editor.receive(change({ prevRev: '8', rev: '9', patch: heading })).ok, true);
    await later();
    press(all, 'z');
    assert.equal(box(), mine);
    assert.equal(words('p2'), 'Theirs');
    key(mine, 'Escape');
    await later();
    assert.equal(words('p1'), `${text.slice(0, 4)}xyz${text.slice(4)}`);
  });
}

test('the ways in that were there put the caret where they did: receive on the block, apply in the text', async (t) => {
  const { editor, write, get } = open(t), mine = write('p1');
  mine.setSelectionRange(4, 4);
  assert.ok(editor.apply(patch()));
  await later();
  assert.equal(document.activeElement, mine);
  assert.deepEqual([mine.selectionStart, mine.selectionEnd], [4, 4]);
  assert.equal(editor[STANDALONE_HISTORY]().receive(change({ prevRev: editor.rev, rev: '9' })), true);
  assert.equal(document.activeElement, get('[data-block-id=p1]'));
});

test('Undo takes back a forwarded change, with its old fence and with steps after it', (t) => {
  const from = open(t), { editor, words, told } = open(t);
  from.editor.apply({ op: 'paragraph-content', id: 'p2', set: { text: 'Theirs' } });
  const [{ ops, rev }] = from.told('ops');
  assert.deepEqual([ops[0].ifRev, rev], ['7', '8'], 'forwarded as it was told of');
  const old = editor.receive({ prevRev: '6', rev: '7', actor: 'Kari', patch: ops });
  assert.equal(old.reason, 'revision', 'made on another page than this');
  assert.equal(words('p2'), P2.text);
  assert.equal(editor.receive({ prevRev: '7', rev, actor: 'Kari', patch: ops }).ok, true);
  assert.ok(editor.apply(patch('p1', 'One')));
  assert.equal(editor.undo(), true);
  assert.deepEqual([words('p1'), words('p2')], ['First paragraph', 'Theirs']);
  assert.equal(editor.undo(), true);
  assert.equal(words('p2'), P2.text);
  assert.deepEqual(told('error'), []);
});

test('under contract 0.2 one editor takes what another has told of', async (t) => {
  const from = open(t, { contract: '0.2' }), to = open(t, { contract: '0.2' });
  from.editor.accept = async () => ({ rev: '8', field_revs: {} });
  to.editor.accept = async () => ({ rev: '9', field_revs: {} });
  from.editor.apply([patch('p2', 'Theirs'), { op: 'move-block', section: page().id, id: 'p2', to: 1 }]);
  await later();
  const [{ ops, rev }] = from.told('ops');
  assert.deepEqual(to.editor.receive({ prevRev: '7', rev, actor: 'Kari', patch: ops }), { ok: true, rev: '8' });
  assert.deepEqual(to.editor.section.blocks, from.editor.section.blocks);
});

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
  const { editor, write, type, told, box, key } = open(t);
  write('p1');
  box().setSelectionRange(15, 15);
  key(box(), 'Enter');
  type(box(), 'Below');
  assert.deepEqual(told('text'), [{ id: null, after: 'p1', field: 'text', text: 'Below' }]);
  assert.equal(editor.receive(change({ patch: patch('p1', 'x') })).reason, 'writing');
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
  assert.equal(app.editor.receive({ ...change(), patch: /** @type {any} */ (patch('p1')) }).ok, false);
  box.setSelectionRange(0, 5);
  press('Italic');
  assert.equal(told.length, 2);
  assert.equal(told[1].text, 'First words');
  assert.match(JSON.stringify(told[1].content), /italic/);
});

const Z = { ctrlKey: true };
/** The author's ways to Undo and Redo. @type {[string, 'undo' | 'redo', (at: ReturnType<typeof open>) => void][]} */
const WAYS = [
  ['the key on a block', 'undo', ({ key, get }) => key(get('[data-block-id=p1]'), 'z', Z)],
  ['the key on a block', 'redo', ({ key, get }) => key(get('[data-block-id=p1]'), 'z', { ...Z, shiftKey: true })],
  ['Ctrl+Y', 'redo', ({ key, get }) => key(get('[data-block-id=p1]'), 'y', Z)],
  ['the key in the bar', 'undo', ({ key, button }) => key(button('Undo'), 'z', Z)],
  ['the button', 'undo', ({ button }) => button('Undo').click()],
  ['the button', 'redo', ({ button }) => button('Redo').click()],
  ['the key in a text nobody has written in', 'undo', ({ write, key }) => key(write('p1'), 'z', Z)],
];
for (const [way, side, press] of WAYS) {
  test(`app-undo: ${side} by ${way} asks the app, once, and takes no step`, (t) => {
    const all = open(t, { 'app-undo': '' }), { editor, told, words, heard } = all;
    editor.apply(patch('p2', 'One'));
    editor.apply(patch('p2', 'Two'));
    editor.undo();
    assert.equal(words('p2'), 'One', 'the app’s own call takes Agility’s step');
    assert.deepEqual(told('undo-request'), []);
    editor.focusBlock('p1');
    heard.length = 0;
    press(all);
    assert.deepEqual(told('undo-request'), [{ history: side }]);
    assert.deepEqual(told('ops'), []);
    assert.equal(words('p2'), 'One');
  });
  test(`without app-undo: ${side} by ${way} is Agility’s own step`, (t) => {
    const all = open(t), { editor, told, words } = all;
    editor.apply(patch('p2', 'One'));
    editor.apply(patch('p2', 'Two'));
    editor.undo();
    editor.focusBlock('p1');
    press(all);
    assert.equal(words('p2'), side === 'undo' ? P2.text : 'Two');
    assert.deepEqual(told('undo-request'), []);
  });
}

test('app-undo: the buttons are on with nothing to undo here, off on a locked page, and follow the attribute', (t) => {
  const { editor, button, told, key, get } = open(t);
  const off = () => ['Undo', 'Redo'].map((name) => button(name).hasAttribute('data-disabled'));
  assert.deepEqual(off(), [true, true]);
  editor.setAttribute('app-undo', '');
  assert.deepEqual(off(), [false, false]);
  editor.readOnly = true;
  assert.deepEqual(off(), [true, true]);
  key(get('[data-block-id=p1]'), 'z', Z);
  assert.deepEqual(told('undo-request'), []);
  editor.readOnly = false;
  editor.removeAttribute('app-undo');
  assert.deepEqual(off(), [true, true]);
});

test('app-undo: what is written in an open text is in the page before the app is asked', (t) => {
  const { write, type, button, heard, words, key, box } = open(t, { 'app-undo': '' });
  type(write('p1'), 'Written');
  const native = key(box(), 'z', Z);
  assert.equal(native, true, 'once something is written, the key in the text is the browser’s');
  heard.length = 0;
  button('Undo').click();
  assert.equal(words('p1'), 'Written');
  assert.deepEqual(heard.map(([name]) => name).filter((name) => name !== 'select'), ['ops', 'undo-request']);
});

/** An app that answers each step when the test says so. @param {any} editor */
function slow(editor) {
  let rev = Number(editor.rev);
  /** @type {{ yes: () => Promise<void>, no: () => Promise<void> }[]} */ const asked = [];
  editor.accept = () => new Promise((done, fail) => {
    asked.push({ yes: () => { done({ rev: String(rev += 1), field_revs: {} }); return later(); },
      no: () => { fail(new Error('Not today')); return later(); } });
  });
  return asked;
}
/** Splits p1 with Enter after "First". @param {ReturnType<typeof open>} at */
function split({ box, key }) {
  box().setSelectionRange(5, 5);
  key(box(), 'Enter');
}
const title = (/** @type {string} */ text) => ({ op: 'patch-block', id: 'h1', set: { heading: text } });

test('with accept: a change handed over on select leaves the author’s own ops event', async (t) => {
  const all = open(t), { editor, told, write } = all, asked = slow(editor);
  write('p1');
  /** @type {any} */ let held = change({ prevRev: '8', rev: '9', patch: title('Theirs') });
  const give = () => { if (held && editor.receive(held).ok) held = null; };
  split(all);
  assert.equal(editor.receive(held).reason, 'saving');
  editor.addEventListener('bp-agility:select', give);
  await asked[0].yes();
  assert.equal(told('ops').length, 1, 'the split is stored, and the app hears of it');
  give();
  assert.equal(held, null, 'and the change goes in right after');
  assert.equal(editor.section.blocks[0].heading, 'Theirs');
});

test('without accept: on select the author’s step is not saved yet, so the answer is saving', (t) => {
  const all = open(t), { editor, write } = all, held = change({ patch: patch('p1') });
  write('p1');
  assert.equal(editor.receive(held).reason, 'writing');
  /** @type {any[]} */ const answers = [];
  for (const name of ['select', 'ops']) {
    editor.addEventListener(`bp-agility:${name}`, () => { answers.push(editor.receive(held).reason); });
  }
  split(all);
  assert.ok(answers.length > 1);
  assert.deepEqual(answers, answers.map(() => 'saving'));
});

for (const [when, run] of /** @type {[string, (give: () => void) => void][]} */ (
  [['on ops', (give) => give()], ['in a microtask from ops', queueMicrotask]])) {
  test(`with accept: an Undo that waits takes the author’s own step after a change handed over ${when}`, async (t) => {
    const { editor, words } = open(t);
    editor.apply(patch('p2', 'One'));
    editor.apply(patch('p2', 'Two'));
    const asked = slow(editor);
    editor.undo();
    editor.undo(); // waits for the first
    let given = false;
    editor.addEventListener('bp-agility:ops', () => run(() => {
      if (given) return;
      given = true;
      editor.receive(change({ prevRev: editor.rev, rev: 'theirs', patch: title('Theirs') }));
    }));
    await asked[0].yes();
    assert.equal(words('p2'), 'One');
    assert.equal(asked.length, 2, 'the second Undo is sent now, and not after the author’s next step');
    await asked[1].yes();
    assert.equal(words('p2'), P2.text);
  });
}

test('a change that is taken is not asked to be reloaded from the select it gives itself', (t) => {
  const { editor } = open(t), held = change();
  /** @type {any[]} */ const again = [];
  editor.addEventListener('bp-agility:select', () => { again.push(editor.receive(held)); });
  assert.equal(editor.receive(held).ok, true);
  assert.deepEqual(again.map(({ next }) => next), ['later']);
});

test('a change handed over as a block is chosen leaves the focus on the way to that block', (t) => {
  const { editor, get } = open(t);
  let held = true;
  editor.addEventListener('bp-agility:select', () => { if (held) held = !editor.receive(change()).ok; });
  editor.focusBlock('p1');
  assert.equal(document.activeElement, get('[data-block-id=p1]'));
});

test('a listener that throws leaves the way open for the next change', (t) => {
  const { editor } = open(t), quiet = (/** @type {Event} */ ev) => ev.preventDefault();
  window.addEventListener('error', quiet);
  t.after(() => window.removeEventListener('error', quiet));
  editor.addEventListener('bp-agility:select', () => { throw new Error('A fault of the app’s'); });
  editor.focusBlock('p2');
  assert.equal(editor.receive(change()).ok, true);
  assert.equal(editor.receive(change({ prevRev: '8', rev: '9' })).ok, true);
});

for (const [how, end] of /** @type {[string, (at: ReturnType<typeof open>) => void][]} */ (
  [['the button', () => {}], ['Escape first', ({ key, box }) => key(box(), 'Escape')]])) {
  for (const taken of [true, false]) {
    test(`app-undo: presses wait for words that wait for the app, which are ${taken ? 'taken' : 'refused'}: ${how}`,
      async (t) => {
        const all = open(t, { 'app-undo': '' }), { editor, write, type, button, told, heard } = all;
        const asked = slow(editor);
        type(write('p1'), 'Written');
        heard.length = 0;
        end(all);
        for (const name of ['Undo', 'Undo', 'Redo']) button(name).click();
        await later();
        assert.deepEqual(told('undo-request'), []);
        await (taken ? asked[0].yes() : asked[0].no());
        assert.deepEqual(told('undo-request').map(({ history }) => history), taken ? ['undo', 'undo', 'redo'] : []);
        if (taken) assert.equal(heard.find(([name]) => name !== 'select')?.[0], 'ops', 'the words come first');
      });
  }
}

/** Words on their way to a slow app, and more written after them.
 * @param {any} t @param {Record<string, string>} attrs */
function wroteOn(t, attrs) {
  const all = open(t, attrs), { editor, write, type, key, box } = all, asked = slow(editor);
  type(write('p1'), 'Written');
  key(box(), 'Escape');
  assert.equal(asked.length, 1, 'the words are on their way');
  return { ...all, asked, more: () => type(box(), 'Written and more') };
}

for (const further of [true, false]) {
  const how = further ? ', with letters that came after' : '';
  test(`app-undo: presses are dropped when another page is shown before the answer${how}`,
    async (t) => {
      const { editor, asked, more, button, told } = wroteOn(t, { 'app-undo': '' });
      if (further) more();
      button('Undo').click();
      button('Undo').click();
      editor.section = page();
      await later();
      await asked[0].yes();
      assert.deepEqual(told('undo-request'), []);
      button('Undo').click();
      await later();
      assert.deepEqual(told('undo-request'), [{ history: 'undo' }], 'a press on the new page is asked for, once');
    });
}

for (const answer of /** @type {('yes' | 'no')[]} */ (['yes', 'no'])) {
  test(`app-undo: a press on the new page doesn’t wait for an answer to the old one, which is then ${answer}`,
    async (t) => {
      const { editor, asked, more, button, told } = wroteOn(t, { 'app-undo': '' });
      more();
      button('Undo').click();
      editor.section = page();
      await later();
      button('Undo').click();
      await later();
      assert.deepEqual(told('undo-request'), [{ history: 'undo' }], 'the press on the new page is asked for at once');
      await asked[0][answer]();
      assert.deepEqual(told('undo-request'), [{ history: 'undo' }], 'and the one on the old page never');
    });
}

for (const attrs of /** @type {Record<string, string>[]} */ ([{ 'app-undo': '' }, {}])) {
  test(`a press that waits touches no letters on either page: ${'app-undo' in attrs ? 'app-undo' : 'without app-undo'}`,
    async (t) => {
      const { editor, asked, more, button, words, write, type, box, told } = wroteOn(t, attrs);
      more();
      button('Undo').click();
      assert.equal(box().value, 'Written and more');
      const old = editor.section, was = structuredClone(old);
      editor.section = page();
      await later();
      const theirs = write('p1');
      type(theirs, 'New words');
      await asked[0].yes();
      assert.deepEqual(old, was, 'the page that is gone is as it was');
      assert.equal(box(), theirs, 'the text on the new page is still open');
      assert.equal(theirs.value, 'New words');
      assert.equal(words('p1'), 'First paragraph');
      assert.equal(asked.length, 1, 'nothing more is sent');
      assert.deepEqual(told('undo-request'), []);
    });
}

for (const taken of [true, false]) {
  test(`app-undo: after a no, words written meanwhile go first, and are ${taken ? 'taken' : 'refused'}: 0.2`,
    async (t) => {
      const { asked, more, button, told, box } = wroteOn(t, { 'app-undo': '', contract: '0.2' });
      more();
      button('Undo').click();
      await asked[0].no();
      assert.equal(asked.length, 2, 'the longer text is sent');
      assert.deepEqual(told('undo-request'), []);
      await (taken ? asked[1].yes() : asked[1].no());
      assert.deepEqual(told('undo-request'), taken ? [{ history: 'undo' }] : []);
      if (!taken) assert.equal(box().value, 'Written and more');
    });
}

test('app-undo: after a no, the press goes with it, and words written since stay in the text: 0.1', async (t) => {
  const { asked, more, button, told, box } = wroteOn(t, { 'app-undo': '', contract: '0.1' });
  more();
  button('Undo').click();
  await asked[0].no();
  assert.equal(asked.length, 1, 'nothing more is sent');
  assert.deepEqual(told('undo-request'), []);
  assert.equal(box().value, 'Written and more');
});
