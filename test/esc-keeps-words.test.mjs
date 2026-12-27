// Escape never costs an author a written word, and Cancel in "Edit paragraph" names those it drops (docs/TEXT-OWNER.md,
// rule 3). The texts on the canvas have theirs in ways-out.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { own, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const doc = view.document, NEW = 'New words', WEB = 'https://example.org/new';
const FORM = '[aria-label="Edit paragraph"][role=group]', PANEL = '[data-slot=agility-block-inspector]';
const BINDING = { id: 'binding', mount({ editor, details, setFields, onBusy }) {
  const binding = mountBindingPanel(editor, details, { onFields: setFields });
  onBusy((busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
  return binding.load;
} };
const seen = (/** @type {string} */ part) => /** @type {any[]} */ ([...doc.querySelectorAll(part)])
  .filter((each) => !each.closest('[hidden]'));
const type = async (/** @type {any} */ at, /** @type {string} */ value) => {
  at.focus();
  at.value = value;
  at.dispatchEvent(new view.Event('input', { bubbles: true }));
  await quiet();
};
const press = async (/** @type {string} */ label) => {
  const [slot] = seen(`ui-button[aria-label="${label}"] [data-slot=button]`);
  slot.focus();
  slot.click();
  await quiet();
};
const said = () => seen('[data-slot=agility-said-line] [role=status]').map((line) => line.textContent).join(' ');
const at = () => doc.activeElement?.getAttribute('data-block-id');
/** Whether there is a step to take back. @param {any} me */
const steps = ({ editor }) => editor.canUndo?.()
  ?? !doc.querySelector('ui-button[aria-label=Undo]').hasAttribute('disabled');
/** The page as it is, and as a string. @param {any} editor */
const page = (editor) => JSON.stringify([editor.section, editor.values], (_, each) => each?.constructor === Object
  ? Object.fromEntries(Object.entries(each).sort()) : each);

for (const [place, mount] of Object.entries({ 'Agility’s own page': (/** @type {any} */ t) => own(t, [BINDING]),
  'an app': WAYS['an app'] })) {
  /** The form is open on p1. @param {string} name @param {(me: any, box: any, form: any) => Promise<void>} run */
  const form = (name, run) => test(`Edit paragraph, ${name}, ${place}`, async (t) => {
    const me = await mount(t);
    me.editor.focusBlock('p1');
    await quiet();
    await press('Edit paragraph');
    await run(me, doc.querySelector(`${FORM} textarea`), () => doc.querySelector(FORM));
    await me.settle();
  });
  const undo = async (/** @type {any} */ me) => { me.editor.undo(); await quiet(); };

  form('Escape puts the words in the page, as one step', async (me, box, open) => {
    const was = page(me.editor);
    await type(box, NEW);
    await me.key('Escape');
    assert.ok(!open());
    assert.match(page(me.editor), /New words/);
    assert.deepEqual([at(), me.editor.selected], ['p1', ['p1']]);
    await undo(me);
    assert.equal(page(me.editor), was);
    assert.equal(steps(me), false);
  });

  form('Escape with nothing written, or the text emptied, only closes', async (me, box, open) => {
    const was = page(me.editor);
    await me.key('Escape');
    assert.deepEqual([!open(), at()], [true, 'p1']);
    await press('Edit paragraph');
    await type(doc.querySelector(`${FORM} textarea`), ' ');
    await me.key('Escape');
    assert.deepEqual([!open(), page(me.editor) === was, steps(me), at()], [true, true, false, 'p1']);
  });

  form('Escape keeps what can’t go in, and says why', async (me, box, open) => {
    const link = open().querySelector('input');
    await type(link, 'https://example.org/new');
    await me.key('Escape');
    assert.match(open()?.lastChild.textContent, /Press Apply link/);
    assert.equal(link.value, 'https://example.org/new');
    await type(link, '');
    await type(box, NEW);
    me.editor.readOnly = true;
    await me.key('Escape');
    assert.match(open()?.lastChild.textContent, /can’t be edited now/);
    assert.equal(box.value, NEW);
    me.editor.readOnly = false;
    await quiet();
  });

  form('Escape with the text emptied keeps an address that isn’t used', async (me, box, open) => {
    const link = open().querySelector('input');
    await type(link, 'https://example.org/new');
    await type(box, '');
    await me.key('Escape');
    assert.ok(open()?.contains(link));
    assert.equal(link.value, 'https://example.org/new');
    assert.match(open().lastChild.textContent, /Press Apply link/);
  });

  form('Escape goes to the block, but not when the author has chosen another one', async (me, box, open) => {
    const link = open().querySelector('input');
    await type(box, NEW);
    await type(link, 'https://example.org/new');
    me.editor.select(['h1']);
    await quiet();
    assert.ok(open(), 'it can’t be applied yet');
    await type(link, '');
    await me.key('Escape');
    assert.ok(!open());
    assert.match(page(me.editor), /New words/);
    assert.deepEqual([at() === 'p1', me.editor.selected], [false, ['h1']]);
  });

  form('Escape belongs to a letter that is being composed', async (me, box, open) => {
    const was = page(me.editor);
    await type(box, NEW);
    for (const props of [{ isComposing: true }, { keyCode: 229 }]) await me.key('Escape', props);
    assert.deepEqual([open()?.contains(box), box.value, page(me.editor) === was], [true, NEW, true]);
  });

  form('Cancel leaves the page, Undo and Redo as they are, and names the words', async (me) => {
    const undone = async (/** @type {'undo' | 'redo'} */ side) => { me.editor[side](); await quiet(); };
    const first = page(me.editor);
    await press('Cancel paragraph');
    await me.open('p1');
    await me.type(' MINE');
    await me.key('Escape');
    const mine = page(me.editor);
    me.editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Else' } }, 'Else');
    await quiet();
    const last = page(me.editor);
    await undone('undo');
    await me.settle();
    assert.equal(page(me.editor), mine);
    me.editor.focusBlock('p1');
    await press('Edit paragraph');
    await type(doc.querySelector(`${FORM} textarea`), 'REJECTED');
    await press('Cancel paragraph');
    assert.equal(doc.querySelector(FORM), null);
    assert.deepEqual([page(me.editor) === mine, me.waiting(), me.warns(), at()], [true, 0, false, 'p1']);
    assert.match(said(), /You pressed Cancel.*: REJECTED\./);
    await undone('redo');
    assert.equal(page(me.editor), last, 'Redo has what it had');
    await undone('undo');
    await undone('undo');
    assert.equal(page(me.editor), first, 'and so has Undo');
    assert.equal(steps(me), false);
    await me.settle();
    assert.doesNotMatch(JSON.stringify(me.stored()), /REJECTED|MINE/);
    await undone('redo');
    assert.equal(page(me.editor), mine);
  });

  form('Cancel names all of a long text', async (me, box) => {
    const all = Array.from({ length: 400 }, (_, i) => `word${i}`);
    await type(box, all.join(' '));
    await press('Cancel paragraph');
    assert.ok(said().includes(`${all.join(' ')}.`));
  });

  form('Cancel of italics alone says that an edit is gone, and no word', async (me, box) => {
    box.setSelectionRange(0, 3);
    await press('Italic');
    await press('Cancel paragraph');
    assert.match(said(), /^You pressed Cancel, so your edit that wasn’t applied there is gone\.$/);
    assert.equal(steps(me), false);
    // Made again, and kept, they aren't gone any more.
    await press('Edit paragraph');
    doc.querySelector(`${FORM} textarea`).setSelectionRange(0, 3);
    await press('Italic');
    await me.key('Escape');
    assert.doesNotMatch(said(), /Cancel/);
    await me.settle();
  });

  const cancelled = async (/** @type {any} */ box, /** @type {(was: string) => string} */ write) => {
    await type(box, write(box.value));
    await press('Cancel paragraph');
    return said().match(/You pressed Cancel.*?gone: (.*)$/)?.[1] ?? (/Cancel/.test(said()) ? said() : '');
  };
  for (const [what, write, want] of /** @type {[string, (was: string) => string, string][]} */ ([
    ['a space more', (was) => was.replace(' ', '  '), ''], ['a space in a word', (was) => `${was[0]} ${was.slice(1)}`, ''],
    ['other punctuation', (was) => `“${was.replace(/\.?$/, '!')}”`, ''],
    ['a word deleted', (was) => was.replace(/ \S+/, ''), ''],
    ['the text emptied', () => '', ''], ['its own words once more', (was) => `${was} ${was}`, ''],
    ['new words last', (was) => `${was} by the pier’s end`, 'by the pier’s end.'],
    ['new words in two places', (was) => `Now ${was} at noon, 👍`, 'Now … at noon, 👍.'],
  ])) form(`Cancel names the new words alone: ${what}`, async (me, box) => {
    assert.equal(await cancelled(box, write), want);
    assert.equal(steps(me), false);
  });

  const GONE = /^You pressed Cancel, so your edit that wasn’t applied there is gone\.$/;
  const mark = async (/** @type {number} */ from, /** @type {number} */ to, /** @type {string} */ href = '') => {
    doc.querySelector(`${FORM} textarea`).setSelectionRange(from, to);
    if (href) await type(doc.querySelector(`${FORM} input`), href);
    doc.querySelector(`${FORM} textarea`).setSelectionRange(from, to);
    await press(href ? 'Apply link' : 'Italic');
  };
  for (const [what, write, href] of /** @type {[string, (was: string) => string, string][]} */ ([
    ['a link and a full stop', (was) => `${was}.`, 'https://example.org/new'],
    ['italics and other punctuation', (was) => `${was}!`, ''],
    ['italics and a deleted word', (was) => was.replace(/ \S+/, ''), ''],
    ['a link and a word that stands elsewhere', (was) => `${was} Elsewhere`, 'https://example.org/new'],
  ])) form(`Cancel says that an edit is gone: ${what}`, async (me, box, open) => {
    me.editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Elsewhere' } }, 'Else');
    await quiet();
    const now = doc.querySelector(`${FORM} textarea`);
    await type(now, write(now.value));
    await mark(0, 2, href);
    await press('Cancel paragraph');
    assert.match(said(), GONE);
    await me.settle();
  });

  form('Cancel of punctuation in formatted words says nothing, and of a mark taken away that an edit is gone',
    async (me, box) => {
      await mark(0, box.value.length);
      await me.key('Escape');
      await press('Edit paragraph');
      const now = doc.querySelector(`${FORM} textarea`);
      assert.equal(await cancelled(now, (was) => `${was.slice(0, 5)},${was.slice(5)}`), '');
      await press('Edit paragraph');
      const next = doc.querySelector(`${FORM} textarea`);
      await type(next, `${next.value}!`);
      await mark(0, 2);
      await press('Cancel paragraph');
      assert.match(said(), GONE);
      await me.settle();
    });

  form('words that are on the page with every part formatted aren’t gone', async (me, box) => {
    assert.equal(await cancelled(box, () => 'Same words'), 'Same words.');
    await press('Edit paragraph');
    await type(doc.querySelector(`${FORM} textarea`), 'Same words');
    await mark(0, 4);
    await mark(4, 10, 'https://example.org/new');
    await me.key('Escape');
    assert.match(page(me.editor), /Same/);
    assert.doesNotMatch(said(), /Cancel/);
    await me.settle();
  });

  form('what Cancel dropped is gone until it is on the page, and a newer Cancel takes its place', async (me, box) => {
    assert.equal(await cancelled(box, () => 'Same'), 'Same.');
    await press('Edit paragraph');
    assert.equal(await cancelled(doc.querySelector(`${FORM} textarea`), () => 'Other words'), 'Other words.');
    await press('Edit paragraph');
    assert.equal(await cancelled(doc.querySelector(`${FORM} textarea`), () => 'Same'), 'Same.');
    await press('Edit paragraph');
    await type(doc.querySelector(`${FORM} textarea`), 'Same');
    await me.key('Escape');
    assert.match(page(me.editor), /Same/);
    assert.doesNotMatch(said(), /Cancel/);
    await me.settle();
  });

  form('Cancel of italics on words somebody else has just written says that an edit is gone', async (me) => {
    me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Their words' } }, 'Theirs');
    await quiet();
    const box = doc.querySelector(`${FORM} textarea`);
    assert.equal(box.value, 'Their words');
    box.setSelectionRange(0, 5);
    await press('Italic');
    await press('Cancel paragraph');
    assert.match(said(), /You pressed Cancel, so your edit that wasn’t applied there is gone\./);
    await me.settle();
  });

  for (const [words, first, then] of /** @type {[string, number[], number[]][]} */ ([
    ['ha ha ha', [0, 5], [3, 8]], ['very very very good', [0, 9], [5, 14]]]))
    for (const href of ['', 'https://example.org/new'])
      form(`Cancel of ${href ? 'a link' : 'italics'} moved among the same words, “${words}”, says that an edit is gone`,
        async (me, box) => {
          await type(box, words);
          await mark(first[0], first[1], href);
          await me.key('Escape');
          await press('Edit paragraph');
          await type(doc.querySelector(`${FORM} textarea`), '');
          await type(doc.querySelector(`${FORM} textarea`), words);
          await mark(then[0], then[1], href);
          await press('Cancel paragraph');
          assert.match(said(), GONE);
          await me.settle();
        });

  form('a comma typed and deleted is no edit, also when the paragraph loses its italics meanwhile',
    async (me, box) => {
      await mark(0, 5);
      await me.key('Escape');
      await press('Edit paragraph');
      const now = () => doc.querySelector(`${FORM} textarea`), { value } = now();
      await type(now(), `${value},`);
      const plain = { blocks: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }] };
      assert.ok(me.editor.apply({ op: 'paragraph-content', id: 'p1', set: { content: plain } }, 'Theirs'));
      await quiet();
      assert.equal(now()?.value, `${value},`, 'the form goes on');
      await type(now(), value);
      await press('Cancel paragraph');
      assert.doesNotMatch(said(), /Cancel/);
      await me.settle();
    });

  const link = () => doc.querySelector(`${FORM} input`);
  form('Cancel names an address that Apply link hasn’t used, until a link has it', async (me) => {
    const was = page(me.editor);
    await type(link(), WEB);
    await press('Cancel paragraph');
    assert.equal(said().trim(), `You pressed Cancel, so words you hadn’t applied there are gone: ${WEB}`);
    assert.deepEqual([page(me.editor) === was, steps(me)], [true, false]);
    await press('Edit paragraph');
    await mark(0, 3, WEB);
    await me.key('Escape');
    assert.ok(page(me.editor).includes(WEB));
    assert.doesNotMatch(said(), /Cancel/);
    await me.settle();
  });

  form('Cancel names new words and an address that isn’t used', async (me, box) => {
    await type(link(), WEB);
    assert.equal(await cancelled(box, () => NEW), `${NEW} … ${WEB}`);
  });

  form('Cancel of an address leaves the words of an earlier Cancel named, and other addresses', async (me, box) => {
    assert.equal(await cancelled(box, () => NEW), `${NEW}.`);
    for (const address of [WEB, 'example.org', '#opening', 'https://a.b/x y']) {
      await press('Edit paragraph');
      await type(link(), address);
      await press('Cancel paragraph');
      assert.ok(said().includes(`gone: ${NEW}.`), address);
      assert.ok(said().endsWith(`gone: ${address}`), address);
    }
    assert.ok(said().includes(`gone: ${WEB} `));
  });

  for (const [what, href] of [['a link', WEB], ['italics', '']])
    form(`Cancel of ${what} and an address that isn’t used says both, and leaves earlier words`, async (me, box) => {
      assert.equal(await cancelled(box, () => NEW), `${NEW}.`);
      await press('Edit paragraph');
      await mark(0, 3, href);
      await type(link(), 'https://example.org/other');
      await press('Cancel paragraph');
      assert.ok(said().includes(`gone: ${NEW}.`));
      assert.ok(said().includes('gone: https://example.org/other '));
      assert.ok(said().endsWith('You pressed Cancel, so your edit that wasn’t applied there is gone.'));
    });

  form('Cancel names an address alone when only somebody else has changed the italics', async (me, box) => {
    await mark(0, 5);
    await me.key('Escape');
    await press('Edit paragraph');
    const now = () => doc.querySelector(`${FORM} textarea`), { value } = now();
    await type(now(), `${value},`);
    const plain = { blocks: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }] };
    assert.ok(me.editor.apply({ op: 'paragraph-content', id: 'p1', set: { content: plain } }, 'Theirs'));
    await quiet();
    await type(now(), value);
    await type(link(), WEB);
    await press('Cancel paragraph');
    assert.ok(said().endsWith(`gone: ${WEB}`));
    assert.doesNotMatch(said(), /your edit/);
    await me.settle();
  });

  // Cancel names new words and an address, and the paragraph has italics or a link that the author didn't touch.
  const EDIT = 'You pressed Cancel, so your edit that wasn’t applied there is gone.';
  const again = async (/** @type {any} */ me) => {
    await me.key('Escape');
    await press('Edit paragraph');
    return doc.querySelector(`${FORM} textarea`);
  };
  form('Cancel says no edit is gone for italics that stand there, with the same word written before them', async (me) => {
    await mark(8, 17);
    const box = await again(me);
    await type(box, `This paragraph: ${box.value}`);
    await type(link(), WEB);
    await press('Cancel paragraph');
    assert.ok(said().endsWith(`gone: This paragraph … ${WEB}`), said());
    assert.doesNotMatch(said(), /your edit/);
  });

  for (const [what, marks] of /** @type {[string, object[]][]} */ ([['takes the italics away', []],
    ['makes a link of them', [{ type: 'link', href: 'https://example.org/theirs' }]]]))
    form(`Cancel says no edit is gone when somebody else ${what}, and the author only wrote words`, async (me) => {
      await mark(0, 7);
      const box = await again(me);
      await type(box, `${box.value}, now`);
      const content = { blocks: [{ type: 'paragraph', content: [{ type: 'text', text: 'Another', marks },
        { type: 'text', text: ' paragraph' }] }] };
      assert.ok(me.editor.apply({ op: 'paragraph-content', id: 'p1', set: { content } }, 'Theirs'));
      await quiet();
      await type(link(), WEB);
      await press('Cancel paragraph');
      assert.ok(said().endsWith(`gone: now … ${WEB}`), said());
      assert.doesNotMatch(said(), /your edit/);
      await me.settle();
    });

  for (const [what, change] of /** @type {[string, (box: any) => Promise<void>][]} */ ([
    ['made', () => mark(9, 16)], ['taken away', () => mark(17, 26)],
    ['deleted with their word', (box) => type(box, box.value.replace(/ paragraph$/, ''))]]))
    form(`Cancel says that an edit is gone too when italics were ${what} beside new words and an address`,
      async (me) => {
        await mark(8, 17);
        const box = await again(me);
        await type(box, `See now: ${box.value}`);
        await change(box);
        await type(link(), WEB);
        await press('Cancel paragraph');
        assert.ok(said().includes(`gone: See now … ${WEB} `), said());
        assert.ok(said().endsWith(EDIT), said());
      });

  form('Cancel says that italics are gone while only the same word in another place has them', async (me, box) => {
    await type(box, 'here and here');
    await again(me);
    await mark(9, 13);
    const content = { blocks: [{ type: 'paragraph', content: [{ type: 'text', text: 'here', marks: [{ type: 'italic' }] },
      { type: 'text', text: ' and here' }] }] };
    assert.ok(me.editor.apply({ op: 'paragraph-content', id: 'p1', set: { content } }, 'Theirs'));
    await quiet();
    await press('Cancel paragraph');
    assert.ok(said().endsWith(EDIT), said());
    await me.settle();
  });

  form('the same address cancelled in two blocks is named until each has it', async (me) => {
    for (const id of ['p1', 'h1']) {
      me.editor.focusBlock(id);
      await quiet();
      await press('Edit paragraph');
      await type(link(), WEB);
      await press('Cancel paragraph');
    }
    for (const id of ['h1', 'p1']) {
      me.editor.focusBlock(id);
      await quiet();
      await press('Edit paragraph');
      await mark(0, 3, WEB);
      await me.key('Escape');
      assert.equal(said().includes(`gone: ${WEB}`), id === 'h1', id);
    }
    await me.settle();
  });

  form('Cancel never puts an address that is data in the bar', async () => {
    await type(link(), 'data:image/png;base64,iVBORw0KGgo=');
    await press('Cancel paragraph');
    assert.match(said(), GONE);
  });

  form('Cancel says nothing of an empty address, or of one the paragraph has', async (me) => {
    await type(link(), '  ');
    await press('Cancel paragraph');
    assert.doesNotMatch(said(), /Cancel/);
    await press('Edit paragraph');
    await mark(0, 3, WEB);
    await me.key('Escape');
    for (const same of [WEB, WEB.replace('https://', '')]) {
      await press('Edit paragraph');
      await type(link(), same);
      await press('Cancel paragraph');
      assert.doesNotMatch(said(), /Cancel/, same);
    }
    await me.settle();
  });

  form('Cancel says no more of an address that Apply link has used than that an edit is gone', async () => {
    await mark(0, 3, WEB);
    await press('Cancel paragraph');
    assert.match(said(), GONE);
  });

  form('Cancel with nothing written says nothing', async (me, box, open) => {
    await press('Cancel paragraph');
    assert.deepEqual([!open(), steps(me), /Cancel/.test(said())], [true, false, false]);
  });

  form('Cancel on a page that is locked names the words', async (me, box, open) => {
    await type(box, NEW);
    me.editor.readOnly = true;
    await press('Cancel paragraph');
    assert.ok(!open());
    assert.match(said(), /You pressed Cancel.*New words/);
    me.editor.readOnly = false;
    await quiet();
  });

  form('filled from a field: Escape puts the words there, and Cancel names them', async (me) => {
    for (const [name, value] of [['Field name', 'summary'], ['Field title', 'Summary']])
      await type(doc.querySelector(`input[aria-label="${name}"]`), value);
    await press('Add field and fill this block');
    const was = page(me.editor);
    for (const [how, out] of /** @type {[string, () => Promise<void>][]} */ ([
      ['Escape', () => me.key('Escape')], ['Cancel', () => press('Cancel paragraph')]])) {
      await press('Edit paragraph');
      await type(doc.querySelector(`${FORM} textarea`), NEW);
      await out();
      assert.deepEqual([page(me.editor) === was, at()], [how === 'Cancel', 'p1'], how);
      if (how === 'Cancel') assert.match(said(), /You pressed Cancel.*New words/);
      else await undo(me);
      assert.equal(page(me.editor), was);
    }
  });
}

const question = (/** @type {string} */ id, /** @type {string} */ prompt) => ({ id, type: 'text', prompt });
const BLOCKS = /** @type {any[]} */ ([{ id: 'h1', type: 'heading', level: 1, heading: 'Lamp' },
  { id: 'ta', type: 'heading', level: 2, heading: 'Hours', anchor: 'hours' },
  { id: 'p1', type: 'paragraph', text: 'It stands here.' }, { id: 'q1', type: 'quote', text: 'Said' },
  { id: 'li', type: 'list', ordered: true, start: 1, items: ['Oil', 'Wick'] },
  { id: 'go', type: 'action', label: 'Read on', href: 'https://example.org/' },
  { id: 'pic', type: 'figure', src: '/a.png', alt: 'A shape', caption: 'Dusk' },
  { id: 'emb', type: 'figure', src: 'data:image/png;base64,iVBORw0KGgo=', alt: 'Inside' },
  { id: 'fo', type: 'form', title: 'Ask', submitLabel: 'Send',
    questions: [question('a', 'Name'), question('b', 'Town')] }]);
const section = () => ({ type: 'section', id: 's1', blocks: structuredClone(BLOCKS), layout: { mode: 'place',
  article: true, compactOrder: 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
  frames: { wide: { cols: 24, ref: true, places: Object.fromEntries(BLOCKS.map(({ id }, i) =>
    [id, { area: [i * 2 + 1, 5, i * 2 + 3, 21] }])) } } } });

/** The field that holds `value`, or is called `name`, in the panel of block `id`. @param {any} t
 * @param {string} id @param {string} name @param {(block: any) => void} [change] the block first */
async function field(t, id, name, change = () => {}) {
  const all = section();
  change(all.blocks.find((/** @type {any} */ each) => each.id === id));
  const me = await own(t, [{ id: 'block-inspector', mount: mountBlockInspector }], /** @type {any} */ (
    { section: all }));
  me.editor.focusBlock(id);
  await quiet();
  const find = (/** @type {string} */ what) => seen(`${PANEL} :is(input, textarea)`)
    .find((each) => each.name === what || each.value === what);
  return { ...me, find, box: find(name), was: page(me.editor), block: () => JSON.stringify(
    me.editor.section.blocks.find((/** @type {any} */ each) => each.id === id)) };
}

test('a field that can’t be changed: Escape keeps the words in the form, and Cancel names them', async (t) => {
  const all = section();
  all.blocks[2].binding = { field: 'title', mode: 'text' };
  const me = await own(t, [BINDING], /** @type {any} */ ({ section: all, values: { title: 'A' },
    fields: [{ name: 'title', title: 'Title', type: 'text', readOnly: true }] }));
  me.editor.focusBlock('p1');
  await quiet();
  await press('Edit paragraph');
  await type(doc.querySelector(`${FORM} textarea`), NEW);
  await me.key('Escape');
  assert.equal(/** @type {any} */ (doc.querySelector(`${FORM} textarea`))?.value, NEW);
  assert.match(doc.querySelector(FORM).lastChild.textContent, /can’t be changed\. Press Cancel paragraph\./);
  await press('Cancel paragraph');
  assert.equal(doc.querySelector(FORM), null);
  assert.match(said(), /You pressed Cancel.*New words/);
  assert.deepEqual([steps(me), me.editor.values], [false, { title: 'A' }]);
});

for (const [id, name, value, want = value] of [['h1', 'heading', NEW], ['h1', 'anchor', 'opening'], ['p1', 'text', NEW],
  ['q1', 'quote', NEW], ['li', 'Wick', NEW], ['go', 'label', NEW], ['go', 'href', WEB],
  ['go', 'href', 'example.org/new', WEB], ['pic', 'alt', NEW], ['pic', 'caption', NEW], ['pic', 'src', WEB],
  ['pic', 'src', 'example.org/new', WEB],
  ['fo', 'Ask', NEW], ['fo', 'Town', NEW]]) {
  test(`${id}, ${name}: Escape in the panel puts “${value}” in the page once, and goes to the block`, async (t) => {
    const me = await field(t, id, name);
    await type(me.box, value);
    await me.key('Escape');
    assert.ok(me.block().includes(want));
    assert.deepEqual([at(), me.editor.selected], [id, [id]]);
    assert.equal(steps(me), true);
    me.undo();
    await quiet();
    assert.deepEqual([page(me.editor) === me.was, steps(me)], [true, false], 'one step');
    await me.settle();
  });
}

test('Escape with nothing written in the panel is no step', async (t) => {
  const me = await field(t, 'go', 'label');
  me.box.focus();
  await me.key('Escape');
  assert.deepEqual([page(me.editor) === me.was, steps(me), at()], [true, false, 'go']);
});

for (const [id, name, part] of [['pic', 'caption', 'Dusk'], ['q1', 'attribution', 'Ann'], ['li', 'Wick', 'Wick'],
  ['ta', 'anchor', 'hours'], ['fo', 'Ask', 'Ask']]) {
  test(`${id}, ${name}: a field that needs no words is emptied by Escape, and one Undo brings them`, async (t) => {
    const me = await field(t, id, name, (block) => { if (id === 'q1') block.attribution = 'Ann'; });
    assert.ok(me.block().includes(`"${part}"`));
    await type(me.box, '');
    await me.key('Escape');
    assert.ok(!me.block().includes(`"${part}"`));
    me.undo();
    await quiet();
    assert.equal(page(me.editor), me.was);
    await me.settle();
  });
}

test('a page that the host has locked: the panel says why its words wait, and leaving asks', async (t) => {
  const me = await field(t, 'h1', 'heading');
  await type(me.box, NEW);
  me.editor.readOnly = true;
  me.box.focus();
  await me.key('Escape');
  const why = () => doc.querySelector('[data-slot=agility-block-errors]').textContent;
  assert.equal(why(), 'This page can’t be edited now. The words are still here.');
  assert.deepEqual([me.box.value, page(me.editor) === me.was, me.warns()], [NEW, true, true]);
  me.editor.readOnly = false;
  await quiet();
  assert.equal(why(), '');
  me.box.focus();
  await me.key('Escape');
  assert.ok(me.block().includes(NEW));
  await me.settle();
});

test('what can’t go in stays in its field, marked, and so do the words beside it', async (t) => {
  const me = await field(t, 'go', 'label');
  await type(me.box, NEW);
  await type(me.find('href'), 'javascript:no');
  await me.key('Escape');
  assert.deepEqual([me.box.value, me.find('href').value, at(), me.warns()], [NEW, 'javascript:no', 'go', true]);
  assert.ok(me.find('href').hasAttribute('data-invalid'));
  await type(me.find('href'), '');
  await me.key('Escape');
  assert.equal(me.find('href').value, 'https://example.org/', 'emptied, it gets back what it had');
  assert.ok(me.block().includes(NEW), 'and nothing holds the other words back');
  await me.settle();
});

for (const [id, name] of [['h1', 'heading'], ['fo', 'Town'], ['li', 'list-start']]) {
  test(`${id}, ${name}: a field that needs words gets its own back when it is emptied`, async (t) => {
    const me = await field(t, id, name), { value } = me.box;
    await type(me.box, '');
    await me.key('Escape');
    assert.deepEqual([me.find(name)?.value, page(me.editor) === me.was, me.warns(), at()], [value, true, false, id]);
  });
}

test('li: an item that has a sublist gets its words back when it is emptied', async (t) => {
  const sub = { text: 'Oil', children: [{ type: 'list', items: ['Lamp oil'] }] };
  const me = await field(t, 'li', 'Oil', (li) => { li.items[0] = sub; });
  await type(me.box, '');
  await me.key('Escape');
  assert.deepEqual([me.find('Oil')?.value, page(me.editor) === me.was, me.warns()], ['Oil', true, false]);
});

test('a new question with only an example: why Undo waits says how to go on', async (t) => {
  const me = await field(t, 'fo', 'Ask');
  me.editor.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Else' } }, 'Else');
  await me.settle();
  const was = page(me.editor);
  await press('Add question');
  const example = me.find('form-placeholder-new');
  await type(example, 'Ola');
  example.blur();
  me.undo();
  await quiet();
  assert.deepEqual([page(me.editor) === was, example.value], [true, 'Ola'], 'nothing is undone');
  assert.match(said(), /^Undo waits\. .* Write the question, or empty its example\.$/);
  await type(example, '');
  me.undo();
  await quiet();
  assert.equal(page(me.editor), me.was);
});

test('a heading that has a link target: why Undo waits never leads to losing it', async (t) => {
  const me = await field(t, 'ta', 'anchor');
  me.editor.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Else' } }, 'Else');
  await me.settle();
  const was = page(me.editor);
  await type(me.box, 'two words');
  // The caret is still in the field, which isn't marked before it is left.
  me.undo();
  await quiet();
  assert.deepEqual([page(me.editor) === was, me.box.value], [true, 'two words'], 'nothing is undone');
  assert.match(said(), /^Undo waits\. .*Write what stood there to give it up\.$/);
  me.box.blur(); // as a press on Undo does
  me.undo();
  await quiet();
  assert.deepEqual([page(me.editor) === was, me.box.value], [true, 'two words']);
  assert.match(said(), /^Undo waits\. Your edit to Link target on .*Correct it, or write “hours” again\.$/);
  await type(me.box, 'hours');
  await me.key('Escape');
  assert.deepEqual([page(me.editor) === was, me.warns()], [true, false], 'as it was');
});

test('Escape in the panel belongs to a letter that is being composed', async (t) => {
  const me = await field(t, 'h1', 'heading');
  me.box.dispatchEvent(new view.Event('compositionstart', { bubbles: true }));
  await type(me.box, NEW);
  for (const props of [{ isComposing: true }, { keyCode: 229 }, {}]) await me.key('Escape', props);
  assert.deepEqual([me.box.value, doc.activeElement === me.box, page(me.editor) === me.was], [NEW, true, true]);
  me.box.dispatchEvent(new view.Event('compositionend', { bubbles: true }));
  await me.key('Escape');
  assert.ok(me.block().includes(NEW));
  await me.settle();
});

test('a web address for a picture that is in the page: Escape puts it in, or keeps it', async (t) => {
  const me = await field(t, 'emb', 'src');
  await press('Use a web address');
  await me.key('Escape');
  assert.equal(page(me.editor), me.was, 'nothing written: it closes');
  await press('Use a web address');
  await type(me.find('src'), 'javascript:no');
  await me.key('Escape');
  assert.deepEqual([me.find('src').value, page(me.editor) === me.was], ['javascript:no', true]);
  await type(me.find('src'), WEB);
  await me.key('Escape');
  assert.ok(me.block().includes(WEB));
  await me.settle();
});

const cancelAddress = async () => {
  doc.querySelector(`${PANEL} [data-inspector-cancel] [data-slot=button]`).click();
  await quiet();
};
test('a web address for a picture that is in the page: Cancel names it, until the picture has it', async (t) => {
  const me = await field(t, 'emb', 'src');
  for (const address of [WEB, 'not an address']) {
    await press('Use a web address');
    await type(me.find('src'), address);
    await cancelAddress();
    assert.match(said(), /^You pressed Cancel, so words you hadn’t applied there are gone: /);
    assert.ok(said().endsWith(`gone: ${address}`));
    assert.deepEqual([page(me.editor) === me.was, steps(me)], [true, false]);
  }
  await press('Use a web address');
  await type(me.find('src'), WEB);
  await cancelAddress();
  await press('Use a web address');
  await type(me.find('src'), WEB);
  await me.key('Escape');
  assert.ok(me.block().includes(WEB));
  assert.ok(!said().includes(WEB));
  assert.match(said(), /gone: not an address$/, 'the other one is gone still');
  await me.settle();
});

test('a web address for a picture: Cancel says nothing of an empty one, or of the picture that is there', async (t) => {
  const me = await field(t, 'emb', 'src');
  for (const address of ['', '  ', 'data:image/png;base64,iVBORw0KGgo=']) {
    await press('Use a web address');
    await type(me.find('src'), address);
    await cancelAddress();
    assert.doesNotMatch(said(), /Cancel/, address);
  }
  // Another picture, as data: megabytes are never put in the bar.
  await press('Use a web address');
  await type(me.find('src'), 'data:image/png;base64,iVBORw0KGgoAAAA=');
  await cancelAddress();
  assert.match(said(), /^You pressed Cancel, so your edit that wasn’t applied there is gone\.$/);
  assert.equal(page(me.editor), me.was);
});

for (const [what, address, want] of [['an address', WEB, `gone: ${WEB}`],
  ['a picture as data', 'data:image/png;base64,iVBORw0KGgoAAAA=', 'your edit that wasn’t applied there is gone.']]) {
  test(`Cancel of ${what} for a picture leaves the words of an earlier Cancel named`, async (t) => {
    const me = await own(t, [{ id: 'block-inspector', mount: mountBlockInspector }, BINDING], /** @type {any} */ (
      { section: section() }));
    me.editor.focusBlock('p1');
    await quiet();
    await press('Edit paragraph');
    await type(doc.querySelector(`${FORM} textarea`), NEW);
    await press('Cancel paragraph');
    assert.ok(said().endsWith(`gone: ${NEW}.`));
    me.editor.focusBlock('emb');
    await quiet();
    await press('Use a web address');
    await type(seen(`${PANEL} [name=src]`)[0], address);
    await cancelAddress();
    assert.ok(said().includes(`gone: ${NEW}.`));
    assert.ok(said().endsWith(want));
    await me.settle();
  });
}

test('Cancel of the address a picture has says nothing, also when it is stored with a space at its end', async (t) => {
  const me = await field(t, 'emb', 'src', (block) => { block.src += ' '; });
  await press('Use a web address');
  await type(me.find('src'), 'data:image/png;base64,iVBORw0KGgo=');
  await cancelAddress();
  assert.doesNotMatch(said(), /Cancel/);
});
