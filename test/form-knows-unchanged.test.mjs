// "Edit paragraph" is open, and somebody else changes the same paragraph. The form knows what the author has changed:
// what they have taken back, or what the page says too, is no change of theirs. So old words never go over newer ones,
// and the bar never says that a change was replaced when it wasn't (docs/TEXT-OWNER.md).
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { REPLACED } from '../src/chrome/form-said.js';
import { paragraphRuns } from '../src/model/paragraph-runs.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, FORM = '[aria-label="Edit paragraph"][role=group]';
const FIRST = 'One two three', THEIRS = 'One 2 three', OTHER = 'One II three', HREF = 'https://a.example/';
const PASSED = 'The paragraph has changed. Applying this puts these words in its place.';
const OLD = 'The paragraph has changed. These are its old words, and they won’t take the place of the new ones.';
const later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });
const PANELS = [{ id: 'block-inspector', mount: mountBlockInspector },
  { id: 'binding', mount(/** @type {any} */ { editor, details, setFields, onBusy }) {
    const binding = mountBindingPanel(editor, details, { onFields: setFields });
    onBusy((/** @type {boolean} */ busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
    return binding.load;
  } }];
const FIELDS = [{ name: 'summary', title: 'Summary', type: 'portableDoc' },
  { name: 'other', title: 'Other', type: 'portableDoc' }, { name: 'plain', title: 'Plain', type: 'text' }];
/** A formatted paragraph. Each part: its words, and 'italic', 'bold' or an address. @param {string[][]} parts */
const formatted = (...parts) => ({ blocks: [{ type: 'paragraph', content: parts.map(([text, mark]) => ({ type: 'text',
  text, marks: !mark ? [] : [/^https/.test(mark) ? { type: 'link', href: mark } : { type: mark }] })) }] });
const BOUND = { p1: { binding: { field: 'summary', mode: 'rich' } },
  values: { summary: formatted([FIRST]), other: formatted([FIRST]) } };

/** The form is open on the last paragraph.
 * @param {import('node:test').TestContext} t @param {{ p1?: object, values?: object }} [start] */
async function page(t, { p1 = { text: FIRST }, values = {} } = {}) {
  /** @type {any} */ let live;
  Object.assign(view, { EventSource: class {
    constructor() { live = this; }
    close() {}
  } });
  t.after(() => { Reflect.deleteProperty(view, 'EventSource'); });
  const section = /** @type {any} */ (initialPage().sections[0]);
  section.blocks[1] = { id: 'p1', type: 'paragraph', ...p1 };
  const me = await own(t, PANELS, /** @type {any} */ ({ section, watch: true, fields: structuredClone(FIELDS),
    values: structuredClone(values) })), { editor } = me;
  const box = () => /** @type {any} */ (doc.querySelector(`${FORM} textarea`));
  const link = () => /** @type {any} */ (doc.querySelector(`${FORM} input`));
  const it = { ...me, box, link,
    block: () => editor.section.blocks.find((/** @type {any} */ each) => each.id === 'p1'),
    note: () => box()?.closest(FORM).lastElementChild.textContent,
    said: () => [...doc.querySelectorAll('[data-words]')].filter((each) => !each.closest('[hidden]'))
      .map((each) => each.textContent).filter(Boolean).join(' | '),
    async press(/** @type {string} */ label) {
      /** @type {any} */ (doc.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`)).click();
      await quiet();
    },
    async write(/** @type {string} */ words, inputType = 'insertText') {
      box().focus();
      box().value = words;
      box().dispatchEvent(new view.InputEvent('input', { bubbles: true, inputType }));
      await quiet();
    },
    async mark(/** @type {string} */ words) {
      const from = box().value.indexOf(words);
      box().focus();
      box().setSelectionRange(from, from + words.length);
      await it.press('Italic');
    },
    /** The author goes to another box in the form. */
    async leave() { link().focus(); await quiet(); },
    async choose(/** @type {string} */ id) { editor.select([id]); await quiet(); await later(); },
    async open() { await it.choose('p1'); await it.press('Edit paragraph'); assert.ok(box(), 'the form is open'); },
    /** Somebody else's step, which the page hears of while focus is nowhere. @param {string} text */
    async theirs(text) {
      /** @type {any} */ (doc.activeElement)?.blur();
      await me.settle();
      const prevRev = me.version();
      me.elsewhere(({ section: { blocks } }) => Object.assign(blocks[1], { text }));
      live.onmessage({ data: JSON.stringify({ prevRev, rev: me.version(), actor: 'agent', start: false,
        patch: { op: 'patch-block', id: 'p1', set: { text } } }) });
      await later();
    },
    /** The app's step. @param {any} op */
    async app(op) { assert.ok(editor.apply(op, 'By the app')); await quiet(); },
    /** The app puts formatted words in the paragraph. @param {any} content */
    puts: (content) => it.app({ op: 'paragraph-content', id: 'p1', set: { content } }),
    async values(/** @type {object} */ next) { editor.values = { ...editor.values, ...next }; await quiet(); },
    async back(/** @type {'undo' | 'redo'} */ side = 'undo') {
      /** @type {any} */ (doc.activeElement)?.blur();
      me[side]();
      await quiet();
      await later();
    },
    /** The paragraph in the page, with _italics_ and [links]. */
    has() {
      const { text, content, binding } = it.block(), from = binding ? editor.values[binding.field] : text ?? content;
      return typeof from === 'string' ? from : paragraphRuns(from)?.map(({ text: words, italic, href }) =>
        italic ? `_${words}_` : href ? `[${words}]` : words).join('') ?? 'bold';
    } };
  await it.open();
  return it;
}
/** @typedef {Awaited<ReturnType<typeof page>>} Me */

/** @type {Record<string, (me: Me) => Promise<unknown>>} */ const APPLY = {
  'Apply paragraph': (me) => me.press('Apply paragraph'),
  'another block': (me) => me.choose('h1'),
  Escape: async (me) => { me.box().focus(); await me.key('Escape'); },
};
const ENDS = { ...APPLY, Cancel: (/** @type {Me} */ me) => me.press('Cancel paragraph') };

/** The author and somebody else write the same. @type {[string, any, (me: Me) => Promise<unknown>, string][]} */
const SAME = [
  ['a word', {}, async (me) => { await me.write(THEIRS); await me.theirs(THEIRS); }, THEIRS],
  ['a word, formatted in pieces', {}, async (me) => {
    await me.write(THEIRS);
    await me.puts(formatted(['One '], ['2 three']));
  }, THEIRS],
  ['italics', {}, async (me) => {
    await me.mark('two');
    await me.puts(formatted(['One '], ['two', 'italic'], [' three']));
  }, 'One _two_ three'],
  ['a line break', {}, async (me) => { await me.write('One\ntwo'); await me.theirs('One\r\ntwo'); }, 'One\r\ntwo'],
  ['a word, in a document field', BOUND, async (me) => {
    await me.write(THEIRS);
    await me.values({ summary: formatted([THEIRS]) });
  }, THEIRS],
  ['a word, theirs first', {}, async (me) => {
    await me.write(`${FIRST}!`);
    await me.theirs(THEIRS);
    assert.equal(me.note(), PASSED);
    await me.write(THEIRS);
  }, THEIRS],
];
for (const [what, start, go, words] of SAME) for (const [how, end] of Object.entries(ENDS)) {
  test(`both write the same, ${what}; ${how}: no step is made, and nothing was replaced`, async (t) => {
    const me = await page(t, start);
    await go(me);
    await me.settle();
    const before = [me.has(), me.note(), me.warns()];
    let steps = 0;
    me.editor.addEventListener('bp-agility:ops', () => { steps++; });
    await end(me);
    assert.ok(!me.box(), 'the form is closed');
    assert.deepEqual([me.has(), me.said(), steps], [words, '', 0]);
    assert.deepEqual(before, [words, '', false], 'nothing was left to apply');
    await me.settle();
  });
}

for (const [how, end] of Object.entries(APPLY)) {
  test(`both write the same, and then the author writes on; ${how}: nobody’s words were replaced`, async (t) => {
    const me = await page(t);
    await me.write(THEIRS);
    await me.theirs(THEIRS);
    await me.write(`${THEIRS} four`);
    assert.equal(me.note(), '');
    await end(me);
    assert.deepEqual([me.has(), me.said()], [`${THEIRS} four`, '']);
    await me.back();
    assert.equal(me.has(), THEIRS);
    await me.settle();
  });

  for (const [what, words] of [['something else', OTHER], ['the first words again', FIRST]]) {
    test(`both write the same, and then somebody puts in ${what}; ${how}: the author’s stand, and the bar says so`,
      async (t) => {
        const me = await page(t);
        await me.write(THEIRS);
        await me.theirs(THEIRS);
        await me.theirs(words);
        assert.deepEqual([me.has(), me.box().value, me.note(), me.warns()], [words, THEIRS, PASSED, true]);
        await end(me);
        assert.deepEqual([me.has(), me.said()], [THEIRS, REPLACED]);
        await me.back();
        assert.equal(me.has(), words);
        await me.settle();
      });
  }

  test(`both write the same, and the author goes back to the first words; ${how}: that isn’t dropped`, async (t) => {
    const me = await page(t);
    await me.write(THEIRS);
    await me.theirs(THEIRS);
    await me.write(FIRST);
    assert.deepEqual([me.note(), me.warns()], [PASSED, true]);
    await end(me);
    assert.deepEqual([me.has(), me.said()], [FIRST, REPLACED]);
    await me.back();
    assert.equal(me.has(), THEIRS);
    await me.settle();
  });
}

/** @type {[string, any, (me: Me) => Promise<unknown>][]} */ const BOTH = [
  ['', {}, (me) => me.theirs(THEIRS)],
  [', in a document field', BOUND, (me) => me.values({ summary: formatted([THEIRS]) })]];
for (const [where, start, theirs] of BOTH) {
  const both = async (/** @type {import('node:test').TestContext} */ t) => {
    const me = await page(t, start);
    await me.write(THEIRS);
    await theirs(me);
    assert.equal(me.note(), '');
    return me;
  };

  for (const [how, end] of Object.entries(APPLY)) {
    test(`both write the same${where}, and then the author writes others over it; ${how}: the bar says so`,
      async (t) => {
        const me = await both(t);
        await me.write(OTHER);
        assert.equal(me.note(), PASSED);
        await me.write(`${OTHER} four`);
        await end(me);
        assert.deepEqual([me.has(), me.said()], [`${OTHER} four`, REPLACED]);
        await me.back();
        assert.deepEqual([me.has(), me.said()], [THEIRS, '']);
        await me.settle();
      });
  }

  for (const [what, ...words] of [['writes others around it', 'one 2 three', 'one 2 four'],
    ['takes it out, writes it again and goes on', 'One  three', `${THEIRS} four`]]) {
    test(`both write the same${where}, and then the author ${what}: nothing was replaced`, async (t) => {
      const me = await both(t);
      for (const each of words) await me.write(each);
      assert.equal(me.note(), '');
      await me.press('Apply paragraph');
      assert.deepEqual([me.has(), me.said()], [words.at(-1), '']);
      await me.back();
      assert.equal(me.has(), THEIRS);
      await me.settle();
    });
  }
}

/** Both make the same change: the author, and somebody else. Then how the author goes back to the first words, and what
 * they write after those.
 * @typedef {(me: Me) => Promise<unknown>} Does
 * @type {[string, any, Does, Does, Does, string?][]} */
const BACK = [
  ['take out a word', {}, (me) => me.write('One three'), (me) => me.theirs('One three'), (me) => me.write(FIRST)],
  ['take out a word, in a document field', BOUND, (me) => me.write('One three'),
    (me) => me.values({ summary: formatted(['One three']) }), (me) => me.write(FIRST)],
  ['take out a word, letter by letter', {}, (me) => me.write('One three'), (me) => me.theirs('One three'),
    async (me) => { for (const each of ['t', 'tw', 'two', 'two ']) await me.write(`One ${each}three`); }],
  ['make a word italic', {}, (me) => me.mark('two'),
    (me) => me.puts(formatted(['One '], ['two', 'italic'], [' three'])), (me) => me.mark('two')],
  ['put in a comma', {}, (me) => me.write('One, two three'), (me) => me.theirs('One, two three'),
    (me) => me.write(FIRST)],
  ['write a word', {}, (me) => me.write(THEIRS), (me) => me.theirs(THEIRS), (me) => me.write(FIRST)],
  ['write a word, later written elsewhere too', {}, (me) => me.write(THEIRS), (me) => me.theirs(THEIRS),
    (me) => me.write(FIRST), ' four 2'],
];
for (const [what, start, mine, theirs, back, more = ' four'] of BACK) for (const [how, end] of Object.entries(APPLY)) {
  test(`both ${what}, the author goes back to the first words and writes on; ${how}: the bar says so`, async (t) => {
    const me = await page(t, start);
    await mine(me);
    await theirs(me);
    const shared = me.has();
    assert.equal(me.note(), '');
    await back(me);
    assert.equal(me.box().value, FIRST);
    for (const each of [' f', ' fo', ' four', more]) await me.write(FIRST + each);
    await end(me);
    assert.deepEqual([me.has(), me.said()], [`${FIRST}${more}`, REPLACED]);
    await me.back();
    assert.deepEqual([me.has(), me.said()], [shared, '']);
    await me.settle();
  });
}

/** The author has taken back what they wrote, after somebody else's change.
 * @type {[string, any, (me: Me) => Promise<unknown>][]} */
const TAKEN_BACK = [
  ['a letter', {}, async (me) => { await me.write(`${FIRST}!`); await me.theirs(THEIRS); await me.write(FIRST); }],
  ['a line break', { p1: { text: 'One\ntwo three' } }, async (me) => {
    await me.write('One two three');
    await me.theirs(THEIRS);
    await me.write('One\ntwo three');
  }],
  ['a line break stored as \\r\\n', { p1: { text: 'One\r\ntwo three' } }, async (me) => {
    await me.write('One two three');
    await me.theirs(THEIRS);
    await me.write('One\ntwo three');
  }],
  ['italics', {}, async (me) => { await me.mark('two'); await me.theirs(THEIRS); await me.mark('two'); }],
  ['a word with a link, by the browser’s Undo', { p1: { content: formatted(['One '], ['two', HREF], [' three']) } },
    async (me) => {
      await me.write('One  three', 'deleteContentBackward');
      await me.puts(formatted([THEIRS]));
      await me.write(FIRST, 'historyUndo');
    }],
];
for (const [what, start, go] of TAKEN_BACK) {
  for (const [how, end] of Object.entries(ENDS)) {
    test(`${what} is taken back after somebody else’s change; ${how}: theirs stands, nothing is said`, async (t) => {
      const me = await page(t, start);
      await go(me);
      const note = me.note();
      await end(me);
      assert.ok(!me.box());
      assert.deepEqual([me.has(), me.said()], [THEIRS, '']);
      assert.equal(note, OLD, 'the form said so before that');
      assert.equal(me.editor.querySelector('[data-block-id=p1] p').textContent, THEIRS, 'and the page shows it');
      await me.settle();
    });
  }

  test(`${what} is taken back after somebody else’s change, and the box is left: it has theirs`, async (t) => {
    const me = await page(t, start);
    await go(me);
    await me.leave();
    assert.deepEqual([me.box().value, me.note(), me.box().closest('[data-block-id]').querySelector('p').textContent],
      [THEIRS, '', THEIRS]);
    await me.write(`${THEIRS} four`);
    assert.equal(me.note(), '');
    await me.choose('h1');
    assert.deepEqual([me.has(), me.said()], [`${THEIRS} four`, '']);
    await me.back();
    assert.equal(me.has(), THEIRS);
    await me.settle();
  });
}

test('taken back, and the author writes on without leaving the box: it says what Apply does, and so does the bar',
  async (t) => {
    const me = await page(t);
    await me.write(`${FIRST}!`);
    await me.theirs(THEIRS);
    await me.write(FIRST);
    assert.equal(me.note(), OLD);
    await me.write(`${FIRST} four`);
    assert.equal(me.note(), PASSED);
    await me.write(`${FIRST} four five`);
    assert.equal(me.note(), '', 'once');
    await me.press('Apply paragraph');
    assert.deepEqual([me.has(), me.said()], [`${FIRST} four five`, REPLACED]);
    await me.back();
    assert.equal(me.has(), THEIRS);
    await me.back('redo');
    assert.equal(me.has(), `${FIRST} four five`);
    await me.settle();
  });

test('the box keeps its words while the author is in another window, and during a press on the page', async (t) => {
  const me = await page(t);
  await me.write(`${FIRST}!`);
  await me.theirs(THEIRS);
  await me.write(FIRST);
  me.box().dispatchEvent(new view.FocusEvent('blur'));
  assert.equal(me.box().value, FIRST, 'the box still has the focus');
  const pressed = me.editor.querySelector('[data-block-id=p1] p');
  const send = (/** @type {string} */ type) => pressed.dispatchEvent(new view.MouseEvent(type, { bubbles: true,
    cancelable: true }));
  send('pointerdown');
  me.box().blur();
  assert.equal(me.box().value, FIRST, 'nothing moves under the press');
  send('pointerup');
  await later();
  assert.equal(me.box().value, THEIRS);
  await me.settle();
});

test('an app writes the same while the author is in the box, and then something else: theirs stay', async (t) => {
  const me = await page(t);
  await me.write(THEIRS);
  let left = 0;
  me.box().addEventListener('blur', () => { left++; });
  me.box().focus();
  await me.puts(formatted([THEIRS]));
  assert.ok(left > 0, 'the drawing took the focus out of the box');
  await me.puts(formatted([OTHER]));
  assert.deepEqual([me.box().value, me.note()], [THEIRS, PASSED]);
  await me.settle();
});

test('a word with a link is written again by hand: that is a change, since the link is gone', async (t) => {
  const me = await page(t, { p1: { content: formatted(['One '], ['two', HREF], [' three']) } });
  await me.write('One  three');
  await me.write(FIRST);
  assert.equal(me.warns(), true);
  await me.theirs(THEIRS);
  assert.equal(me.note(), PASSED);
  await me.choose('h1');
  assert.deepEqual([me.has(), me.said()], [FIRST, REPLACED]);
  await me.back();
  assert.equal(me.has(), THEIRS);
  await me.settle();
});

test('a text with \\r\\n that the author has written in and taken back is left as it is', async (t) => {
  const me = await page(t, { p1: { text: 'One\r\ntwo' } });
  await me.write('One\ntwo!');
  await me.write('One\ntwo');
  await me.choose('h1');
  assert.deepEqual([me.has(), me.warns()], ['One\r\ntwo', false]);
  await me.settle();
});

for (const [how, again] of /** @type {[string, (me: Me) => Promise<unknown>][]} */ ([
  ['in the same way', (me) => me.theirs(FIRST)], ['formatted', (me) => me.puts(formatted(['One '], ['two three']))]])) {
  test(`somebody else’s change is taken back, stored ${how}: the form doesn’t say any more that there is one`,
    async (t) => {
      const me = await page(t);
      await me.write(`${FIRST} four`);
      await me.theirs(THEIRS);
      assert.equal(me.note(), PASSED);
      await again(me);
      assert.deepEqual([me.note(), me.box().value], ['', `${FIRST} four`]);
      await me.press('Apply paragraph');
      assert.deepEqual([me.has(), me.said()], [`${FIRST} four`, '']);
      await me.settle();
    });
}

test('the field gets words in bold, which the form can’t show: it says that it has the old ones', async (t) => {
  const me = await page(t, BOUND);
  await me.values({ summary: formatted([THEIRS, 'bold']) });
  assert.deepEqual([me.box().value, me.note()], [FIRST, OLD]);
  await me.write(`${FIRST} four`);
  assert.equal(me.note(), PASSED);
  await me.press('Apply paragraph');
  assert.deepEqual([me.has(), me.said()], [`${FIRST} four`, REPLACED]);
  await me.back();
  assert.equal(me.has(), 'bold');
  await me.settle();
});

test('the paragraph is filled from another field with the very same words: the form says that it has changed',
  async (t) => {
    const me = await page(t, BOUND);
    await me.write(`${FIRST} four`);
    await me.app({ op: 'set-block-binding', id: 'p1', field: 'other', mode: 'rich' });
    assert.equal(me.note(), PASSED);
    await me.press('Cancel paragraph');
    assert.equal(me.has(), FIRST);
    await me.settle();
  });

/** Each way the words can fail to go in. @type {[string, RegExp, (me: Me, stop: boolean) => unknown][]} */
const REFUSED = [
  ['the editor refuses the words', /The editor refused the change/, ({ editor }, stop) => {
    if (stop) editor.apply = () => false;
    else delete editor.apply;
  }],
  ['the page is locked', /This page can’t be edited now/, ({ editor }, stop) => { editor.readOnly = stop; }],
  ['the editor refuses the words, since an app answers later', /The editor refused the change/, ({ editor }, stop) => {
    editor.accept = stop ? () => Promise.reject(new Error('No room')) : null;
  }]];
for (const [what, why, set] of REFUSED) {
  test(`${what}, and then somebody else writes the same: nothing is left, and nothing says so`, async (t) => {
    const me = await page(t);
    await me.write(THEIRS);
    set(me, true);
    await me.choose('h1');
    assert.match(me.note(), why);
    assert.match(me.said(), /isn’t applied/);
    set(me, false);
    await quiet();
    await me.theirs(THEIRS);
    assert.deepEqual([me.note(), me.said(), me.warns()], ['', '', false]);
    await me.choose('p1');
    await me.choose('h1');
    assert.ok(!me.box());
    assert.deepEqual([me.has(), me.said()], [THEIRS, '']);
    await me.back();
    assert.equal(me.has(), FIRST);
    await me.settle();
  });

  test(`${what}, and then somebody else writes something else: the author’s are kept`, async (t) => {
    const me = await page(t);
    await me.write(THEIRS);
    set(me, true);
    await me.choose('h1');
    set(me, false);
    await quiet();
    await me.theirs(OTHER);
    assert.deepEqual([me.box().value, me.note(), me.warns()], [THEIRS, PASSED, true]);
    await me.press('Apply paragraph');
    assert.deepEqual([me.has(), me.said()], [THEIRS, REPLACED]);
    await me.back();
    assert.equal(me.has(), OTHER);
    await me.settle();
  });
}

test('an address that isn’t used stays, and so does what is said of it, when both write the same', async (t) => {
  const me = await page(t);
  await me.write(THEIRS);
  me.link().value = HREF;
  me.link().dispatchEvent(new view.Event('input', { bubbles: true }));
  await me.press('Apply paragraph');
  assert.match(me.note(), /Press Apply link/);
  await me.theirs(THEIRS);
  assert.deepEqual([me.link().value, me.warns()], [HREF, true]);
  assert.match(me.note(), /Press Apply link/);
  await me.press('Cancel paragraph');
  assert.match(me.said(), new RegExp(HREF));
  await me.settle();
});

test('closed and opened again after somebody else’s change, and after a reload: the form has the newest', async (t) => {
  const me = await page(t);
  await me.write(`${FIRST}!`);
  await me.theirs(THEIRS);
  await me.write(FIRST);
  await me.press('Apply paragraph');
  await me.open();
  assert.deepEqual([me.box().value, me.note()], [THEIRS, '']);
  await me.write(`${THEIRS} four`);
  await me.press('Apply paragraph');
  assert.deepEqual([me.has(), me.said()], [`${THEIRS} four`, '']);
  await me.settle();
  await me.reopened();
  assert.equal(doc.querySelector('[data-block-id=p1] p')?.textContent, `${THEIRS} four`);
});

/** The author takes a mark out by writing its words again by hand. The browser's Undo and Redo then go through what
 * they wrote. @type {[string, string, string][]} */
const MARKED = [['a link', HREF, 'One [two] three'], ['italics', 'italic', 'One _two_ three']];
for (const [what, mark, marked] of MARKED) {
  const start = { p1: { content: formatted(['One '], ['two', mark], [' three']) } };
  /** @param {Me} me @param {string[]} words */
  const undo = async (me, ...words) => { for (const each of words) await me.write(each, 'historyUndo'); };
  const again = async (/** @type {Me} */ me) => {
    await me.write('One  three', 'deleteContentBackward');
    await me.write(FIRST);
    await me.write(`${FIRST}!`);
  };

  for (const [how, end] of Object.entries(APPLY)) {
    test(`${what} taken out by hand, and one more letter undone in the box; ${how}: it stays out`, async (t) => {
      const me = await page(t, start);
      await again(me);
      await undo(me, FIRST);
      assert.equal(me.warns(), true, 'the author has changed something');
      await end(me);
      assert.deepEqual([me.has(), me.said()], [FIRST, '']);
      await me.back();
      assert.equal(me.has(), marked);
      await me.settle();
    });
  }

  test(`${what} taken out by hand, one more letter undone, and somebody else’s change: the author’s stand`,
    async (t) => {
      const me = await page(t, start);
      await again(me);
      await undo(me, FIRST);
      await me.theirs(THEIRS);
      assert.deepEqual([me.box().value, me.note()], [FIRST, PASSED]);
      await me.leave();
      assert.equal(me.box().value, FIRST);
      await me.choose('h1');
      assert.deepEqual([me.has(), me.said()], [FIRST, REPLACED]);
      await me.settle();
    });

  test(`${what} taken out by hand, and two letters undone one after the other: it stays out`, async (t) => {
    const me = await page(t, start);
    await again(me);
    await me.write(`${FIRST}!?`);
    await undo(me, `${FIRST}!`, FIRST);
    assert.equal(me.warns(), true);
    await me.press('Apply paragraph');
    assert.equal(me.has(), FIRST);
    await me.settle();
  });

  test(`${what} taken out by hand, a letter undone and done again: it stays out`, async (t) => {
    const me = await page(t, start);
    await again(me);
    await undo(me, FIRST);
    await me.write(`${FIRST}!`, 'historyRedo');
    await me.press('Apply paragraph');
    assert.equal(me.has(), `${FIRST}!`);
    await me.settle();
  });

  test(`${what} taken out by hand, and all of it undone: it is back, and Redo takes it out again`, async (t) => {
    const me = await page(t, start);
    await again(me);
    await undo(me, FIRST, 'One  three', FIRST);
    assert.equal(me.warns(), false, 'as it was opened');
    await me.write('One  three', 'historyRedo');
    await me.write(FIRST, 'historyRedo');
    assert.equal(me.warns(), true);
    await undo(me, 'One  three', FIRST);
    await me.press('Apply paragraph');
    assert.deepEqual([me.has(), me.said()], [marked, '']);
    await me.settle();
  });

  test(`the word with ${what} is deleted after another letter, and that is undone: the mark is back`, async (t) => {
    const me = await page(t, start);
    await me.write(`${FIRST}!`);
    await me.write('One  three!', 'deleteContentBackward');
    await undo(me, `${FIRST}!`);
    await me.press('Apply paragraph');
    assert.equal(me.has(), `${marked}!`);
    await me.settle();
  });
}

test('italics by the button are no step of the browser’s: its Undo leaves them, and gives them back with their word',
  async (t) => {
    const me = await page(t);
    await me.write(`${FIRST}!`);
    await me.mark('two');
    await me.write(FIRST, 'historyUndo');
    await me.write('One  three', 'deleteContentBackward');
    await me.write(FIRST, 'historyUndo');
    await me.press('Apply paragraph');
    assert.equal(me.has(), 'One _two_ three');
    await me.settle();
  });

/** The form's words go in before those in the panel's field, and it stays open.
 * @type {[string, string][]} */
const FIELD = [['the very same words', THEIRS], ['words that the editor refuses', OTHER]];
for (const [what, words] of FIELD) {
  const start = async (/** @type {import('node:test').TestContext} */ t) => {
    const me = await page(t);
    await me.write(THEIRS);
    const field = /** @type {any} */ (doc.querySelector(
      '[data-slot=agility-block-inspector] [data-block-type]:not([hidden]) textarea[name=text]'));
    field.focus();
    await quiet();
    const { editor } = me, { apply } = editor;
    editor.apply = (/** @type {any[]} */ ...step) => !JSON.stringify(step).includes(OTHER) && apply.apply(editor, step);
    for (const each of [`${words}.`, words]) {
      field.value = each;
      field.dispatchEvent(new view.Event('input', { bubbles: true }));
    }
    await quiet();
    me.box().focus();
    await quiet();
    await later();
    editor.apply = apply;
    assert.deepEqual([me.has(), me.box()?.value], [THEIRS, THEIRS], 'the form’s went in, and it is open');
    return me;
  };

  test(`the panel’s field has ${what}, and the browser’s Undo in the form’s box: the page gets what the box says`,
    async (t) => {
      const me = await start(t);
      await me.write(FIRST, 'historyUndo');
      assert.equal(me.editor.querySelector('[data-block-id=p1] p').textContent, FIRST);
      await me.write(`${FIRST} four`);
      await me.press('Apply paragraph');
      assert.equal(me.has(), `${FIRST} four`);
      await me.settle();
    });

  test(`the panel’s field has ${what}, and then somebody puts the first words back: the form has them`, async (t) => {
    const me = await start(t);
    await me.puts(formatted([OTHER]));
    await me.puts(formatted([FIRST]));
    assert.deepEqual([me.box().value, me.note()], [FIRST, '']);
    await me.settle();
  });

  test(`the panel’s field has ${what}, and somebody puts the first words back at once: the form has them`,
    async (t) => {
      const me = await start(t);
      await me.app({ op: 'patch-block', id: 'p1', set: { text: FIRST } });
      assert.deepEqual([me.box().value, me.note()], [FIRST, '']);
      await me.settle();
    });
}

/** A paragraph that is filled from a document field, and the words there.
 * @type {[string, any, (words: string) => any][]} */
const FILLED = [['formatted words', BOUND, (words) => formatted([words])],
  ['plain words', { p1: { binding: { field: 'plain', mode: 'text' } }, values: { plain: FIRST } }, (words) => words]];
for (const [what, start, as] of FILLED) {
  const put = (/** @type {Me} */ me, /** @type {string} */ words) =>
    me.values({ [start.p1.binding.field]: as(words) });

  for (const [how, end] of Object.entries(APPLY)) {
    test(`${what} from a document field, and both change them; ${how}: the bar says so until that is undone`,
      async (t) => {
        const me = await page(t, start);
        await me.write(OTHER);
        await put(me, THEIRS);
        await end(me);
        assert.deepEqual([me.has(), me.said()], [OTHER, REPLACED]);
        await me.back();
        assert.deepEqual([me.has(), me.said()], [THEIRS, '']);
        await me.settle();
      });

    test(`${what} from a document field: both write the same, and the author goes back; ${how}: the bar says so`,
      async (t) => {
        const me = await page(t, start);
        await me.write(THEIRS);
        await put(me, THEIRS);
        await me.write(FIRST);
        await end(me);
        assert.deepEqual([me.has(), me.said()], [FIRST, REPLACED]);
        await me.back();
        assert.deepEqual([me.has(), me.said()], [THEIRS, '']);
        await me.settle();
      });
  }

  test(`${what} from a document field, replaced as another block is chosen, and undone at once: it isn’t said`,
    async (t) => {
      const me = await page(t, start);
      await me.write(OTHER);
      await put(me, THEIRS);
      me.editor.select(['h1']);
      me.undo();
      await quiet();
      assert.deepEqual([me.has(), me.said()], [THEIRS, '']);
      me.redo();
      await quiet();
      assert.deepEqual([me.has(), me.said()], [OTHER, '']);
      await me.settle();
    });
}
