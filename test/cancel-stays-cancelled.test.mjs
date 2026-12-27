// Agility's own page, with a line that breaks. Words from "Edit paragraph" went in before newer ones from the panel's
// field, the answer to that save was lost, and the next save finds that the server has it. Cancel in the form then
// takes the form's words out of the steps that the browser keeps for a reload too, also when no later save is stored.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { bootStandalone } from '../src/chrome/standalone-shell.js';
import { paragraphRuns } from '../src/model/paragraph-runs.js';
import { view } from '../test-support/held-saves.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

const doc = view.document, FORM = '[aria-label="Edit paragraph"][role=group]';
const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const START = 'Another paragraph', KEPT = 'agility:standalone-history:v1:/api/draft';
const PANELS = [{ id: 'block-inspector', mount: (/** @type {any} */ ctx) => mountBlockInspector(ctx) },
  { id: 'binding', mount(/** @type {any} */ { editor, details, setFields, onBusy }) {
    const binding = mountBindingPanel(editor, details, { onFields: setFields });
    onBusy((/** @type {boolean} */ busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
    return binding.load;
  } }];
const wordsOf = (/** @type {any} */ block) => block.text
  ?? paragraphRuns(block.content)?.map(({ text }) => text).join('');

/** The page, with the paragraph chosen. @param {import('node:test').TestContext} t */
async function open(t) {
  const p = await ownPage(t), { s } = p;
  let editor = p.editor;
  const area = () => /** @type {any} */ (doc.querySelector(`${FORM} textarea`));
  const press = async (/** @type {string} */ label) => {
    /** @type {any} */ (doc.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`)).click();
    await settled();
  };
  const write = async (/** @type {any} */ box, /** @type {string} */ words) => {
    box.focus();
    await settled();
    box.value = words;
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    await settled();
  };
  const now = (id = 'p1') => wordsOf(editor.section.blocks.find((/** @type {any} */ each) => each.id === id));
  const it = { s, area, now, get editor() { return editor; }, said: () => p.line(),
    async form() {
      editor.focusBlock('p1');
      await settled();
      await press('Edit paragraph');
      ok(area(), 'the form is open');
    },
    inForm: (/** @type {string} */ words) => write(area(), words),
    /** Writes in the panel's field, and goes back to the form. */
    async inField(/** @type {string} */ words) {
      await write(p.field('text'), words);
      area().focus();
      await settled();
    },
    async cancel() { await press('Cancel paragraph'); ok(!area(), 'the form is closed'); },
    /** What the server got last is stored, but the answer is lost. The next save finds out, and is on its way. */
    async found(/** @type {string} */ next) {
      await it.inForm('In the form');
      await it.inField('In the field');
      await s.answer(); // the form's words, alone
      equal(s.waiting(), 1);
      await s.answer('after');
      await it.inField(next);
      await s.answer(); // refused: another version
      equal(s.asked.at(-1), 'GET /api/draft');
      await s.answer();
      deepEqual([s.asked.at(-1), s.waiting(), s.page.rev], ['PUT /api/draft', 1, '3']);
    },
    /** The page is loaded again. The old one hears and sends nothing more. */
    async reload() {
      view.dispatchEvent(new view.Event('pagehide'));
      s.hold = false;
      doc.body.replaceWith(doc.importNode(new view.DOMParser().parseFromString(HTML, 'text/html').body, true));
      editor = /** @type {any} */ (doc.querySelector('bp-agility'));
      await bootStandalone(editor, /** @type {any} */ (PANELS));
      await settled();
    },
    /** The words after each Undo, as far as it goes, and then after each Redo. */
    async walk() {
      const seen = [now()];
      for (const side of /** @type {const} */ (['undo', 'redo'])) {
        while (editor[side]()) { await settled(); seen.push(now()); }
      }
      return seen;
    },
    kept: () => view.sessionStorage.getItem(KEPT) ?? '' };
  await it.form();
  return it;
}

for (const when of ['while the later save is on its way', 'after that save has failed']) {
  test(`Cancel ${when}: a reload doesn’t bring the cancelled words back`, async (t) => {
    const p = await open(t);
    await p.found('In the field again');
    if (when.startsWith('after')) await p.s.answer('before');
    await p.cancel();
    if (when.startsWith('while')) await p.s.answer('before');
    await p.reload();
    deepEqual(await p.walk(), ['In the field', START, 'In the field']);
  });
}

test('Cancel after a later save is stored, or with no answer lost, does what it did', async (t) => {
  const p = await open(t);
  await p.found('In the field again');
  await p.s.settle();
  await p.cancel();
  await p.reload();
  deepEqual(await p.walk(), ['In the field again', 'In the field', START, 'In the field', 'In the field again']);

  const other = await open(t);
  await other.inForm('In the form');
  await other.inField('In the field');
  await other.s.settle();
  await other.cancel();
  await other.reload();
  deepEqual(await other.walk(), ['In the field', START, 'In the field']);
});

test('no Cancel: the form’s step is the author’s, and stays', async (t) => {
  const p = await open(t);
  await p.found('In the field again');
  await p.s.answer('before');
  await p.reload();
  deepEqual(await p.walk(), ['In the field', 'In the form', START, 'In the form', 'In the field']);
});

test('the server has only the form’s words: they are its page, so their step stays', async (t) => {
  const p = await open(t);
  await p.inForm('In the form');
  await p.inField('In the field');
  await p.s.answer('after');
  await p.inField('In the field again');
  await p.s.answer(); // refused: another version
  await p.s.answer();
  equal(p.s.asked.at(-1), 'PUT /api/draft');
  await p.cancel();
  await p.s.answer('before');
  await p.reload();
  deepEqual(await p.walk(), ['In the form', START, 'In the form']);
});

test('a second form is cancelled too, and neither’s words come back', async (t) => {
  const p = await open(t);
  await p.found('In the field again');
  await p.s.answer('before');
  await p.cancel();
  await p.form();
  await p.inForm('Second form');
  await p.inField('Second field');
  await p.s.answer('before');
  await p.cancel();
  equal(p.now(), 'Second field');
  await p.reload();
  deepEqual(await p.walk(), ['In the field', START, 'In the field']);
});

test('the author writes on after Cancel, and that is stored: every step but the form’s is there', async (t) => {
  const p = await open(t);
  await p.found('In the field again');
  await p.s.answer('before');
  await p.cancel();
  p.editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Written on' } }, 'Mine');
  await settled();
  await p.s.settle();
  equal(p.s.page.section.blocks[0].text, 'Written on');
  await p.reload();
  equal(p.now('h1'), 'Written on');
  deepEqual(await p.walk(), ['In the field again', 'In the field again', 'In the field', START,
    'In the field', 'In the field again', 'In the field again']);
});

test('the author wrote elsewhere before Cancel: it isn’t certain, so every step stays', async (t) => {
  const p = await open(t);
  await p.found('In the field again');
  await p.s.answer('before');
  p.editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Elsewhere' } }, 'Mine');
  await settled();
  await p.s.answer('before');
  await p.cancel();
  ok(/Cancel (left a step|didn’t take back)/.test(p.said()), p.said());
  await p.reload();
  deepEqual(await p.walk(), ['In the field', 'In the form', START, 'In the form', 'In the field']);
});

test('somebody else, or another tab, changes the page meanwhile: Undo starts over, and nothing is kept', async (t) => {
  const p = await open(t);
  await p.found('In the field again');
  p.s.theirs('Theirs');
  await p.s.settle();
  await p.cancel();
  await p.reload();
  deepEqual([p.now('h1'), p.kept(), await p.walk()], ['Theirs', '', ['In the field']]);
});

/** What the browser's storage does from now on. `none`: it has no room at all. `full`: no more than there is in it.
 * `shut`: it can't be read or changed. Answers with what opens it. @param {any} t @param {string} how */
function storage(t, how) {
  const own = Object.getPrototypeOf(view.sessionStorage), { setItem } = own;
  const size = () => Object.entries(view.sessionStorage).join().length, room = size();
  const no = (/** @type {string} */ name) => { throw new view.DOMException('No', name); };
  const mocks = how === 'shut' ? ['getItem', 'setItem', 'removeItem'].map((each) =>
    t.mock.method(own, each, () => no('SecurityError')))
    : [t.mock.method(own, 'setItem', function put(/** @type {string} */ key, /** @type {string} */ value) {
      const was = own.getItem.call(this, key);
      if (how === 'none') no('QuotaExceededError');
      setItem.call(this, key, value);
      if (size() <= room) return;
      if (was === null) own.removeItem.call(this, key); else setItem.call(this, key, was);
      no('QuotaExceededError');
    })];
  return () => { for (const { mock } of mocks) mock.restore(); };
}

for (const how of ['none', 'shut']) {
  test(`the browser’s storage is ${how} all along: Cancel works, and there is no Undo after a reload`, async (t) => {
    const p = await open(t);
    storage(t, how);
    await p.found('In the field again');
    await p.s.answer('before');
    await p.cancel();
    equal(p.now(), 'In the field again');
    await p.reload();
    deepEqual(await p.walk(), ['In the field']);
  });
}

test('the browser’s storage is full when Cancel is pressed: the other steps are still kept', async (t) => {
  const p = await open(t);
  await p.found('In the field again');
  await p.s.answer('before');
  storage(t, 'full');
  await p.cancel();
  await p.reload();
  deepEqual(await p.walk(), ['In the field', START, 'In the field']);
});

test('the browser’s storage is shut when Cancel is pressed, and open again later: no step is lost', async (t) => {
  const p = await open(t);
  await p.found('In the field again');
  await p.s.answer('before');
  const reopen = storage(t, 'shut');
  await p.cancel();
  reopen();
  await p.reload();
  // It couldn't be told of Cancel. A step too many is better than none.
  deepEqual(await p.walk(), ['In the field', 'In the form', START, 'In the form', 'In the field']);
});
