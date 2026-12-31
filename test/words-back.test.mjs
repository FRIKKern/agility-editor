// The first words an author writes in a text are stored under contract 0.2, and so is their Undo. The app here does
// with each step what Core does: it reads it as JSON and merges the patch into the block. A key can't be taken away.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { app, page, shown } from '../test-support/core-app.mjs';

const OLD = 'Older words', SRC = 'https://a.example/a.png';
const PICTURE = { type: 'figure', src: SRC, alt: 'A mark' }, IMAGE = { ...PICTURE, type: 'image' };
const RICH = [{ type: 'text', text: 'Bold', marks: ['strong'] }];
const REFUSED = null;
const refused = (/** @type {string} */ key, /** @type {Record<string, unknown>} */ block) =>
  /** @type {[string, Record<string, unknown>, null]} */ ([key, block, REFUSED]);
/** A text on a block that holds no words under its own key. The last is what Undo puts in the text, or that the step
 * is refused: everything is, but for the few shapes in words-back.js, each of which is here.
 * @type {[string, Record<string, unknown>, string | null][]} */
const TEXTS = [
  ['caption', PICTURE, ''],
  ['caption', IMAGE, ''],
  ['caption', { type: 'image', src: SRC }, ''],
  ['caption', { type: 'figure' }, ''],
  // A picture's alt text, whatever other words it has.
  ...[{}, { caption: '' }, { caption: OLD }, { caption: '', width: 40, height: 30 }, { label: OLD }, { title: OLD },
    { name: OLD }, { text: OLD }].flatMap((more) => ['figure', 'image'].map((type) =>
    /** @type {[string, Record<string, unknown>, string]} */ (['alt', { type, src: SRC, ...more }, '']))),
  ['heading', { type: 'heading', level: 2, name: OLD }, OLD],
  ['heading', { type: 'heading', level: 2, name: ` ${OLD} ` }, OLD],
  ['heading', { type: 'heading', level: 1, tone: 'lead', name: OLD }, OLD],
  ['text', { type: 'paragraph', name: OLD }, OLD],
  ['text', { type: 'paragraph', tone: 'lead', name: OLD }, OLD],

  // A picture with words that could be its caption.
  ...['text', 'label', 'content'].map((key) => refused('caption', { ...PICTURE, [key]: OLD })),
  ...['child', 'slots'].map((key) => refused('caption', { ...PICTURE, [key]: { caption: OLD } })),
  // No picture to describe, and one that is described inside.
  refused('alt', { type: 'figure' }),
  refused('alt', { type: 'figure', src: SRC, content: { alt: OLD } }),
  refused('alt', { type: 'figure', src: SRC, child: { alt: OLD } }),
  // No words at all, none that show, formatted words, and words under two keys.
  refused('heading', { type: 'heading', level: 2 }),
  ...['', ' ', RICH].map((name) => refused('heading', { type: 'heading', level: 2, name })),
  refused('heading', { type: 'heading', level: 2, name: OLD, title: OLD }),
  // Any other block.
  refused('text', { type: 'callout', title: OLD }),
];

for (const [key, block, back] of TEXTS) for (const article of back === REFUSED ? [true] : [false, true]) {
  const what = `${JSON.stringify(block)}${article ? ', in an article' : ''}`;
  if (back === REFUSED) {
    test(`the first ${key} is refused before it is sent, on ${what}`, () => {
      const start = page(block, article), { el, errors, host } = app(start);
      equal(el.apply({ op: 'patch-block', id: 'p1', set: { [key]: 'New words' } }), false);
      deepEqual([errors.length, errors[0].code, host.sent, el.section], [1, 'patch', [], start]);
    });
    continue;
  }
  test(`the first ${key} is stored, and Undo and Redo of it, on ${what}`, async () => {
    const start = page(block, article), { el, errors, host } = app(start);
    const step = async (/** @type {() => boolean} */ run) => {
      ok(run(), JSON.stringify(errors));
      await setImmediate();
      deepEqual(errors, []);
      deepEqual(el.section, host.page, 'the editor and the app hold the same page');
    };
    await step(() => el.apply({ op: 'patch-block', id: 'p1', set: { [key]: 'New words' } }));
    equal(host.page.blocks[1][key], 'New words');
    for (let round = 0; round < 2; round++) {
      await step(() => el.undo());
      equal(host.page.blocks[1][key], back);
      // Nothing that was there is gone, and nothing is new but the words that stood in for this text.
      const was = shown(start), now = shown(host.page);
      for (const where of Object.keys(was)) {
        const added = [...now[where]];
        for (const word of was[where]) {
          ok(added.includes(word), `${where}: “${word}” is gone`);
          added.splice(added.indexOf(word), 1);
        }
        ok(added.every((word) => back && word.includes(back)), `${where}: ${added} is new`);
      }
      await step(() => el.redo());
      equal(host.page.blocks[1][key], 'New words');
    }
    deepEqual(host.sent.length, 5);
  });
}

/** An app or an agent changes one key of the block, in one of the two ways the editor takes.
 * @type {((change: Record<string, unknown>) => Record<string, unknown>)[]} */
const SPELLINGS = [(set) => ({ set }), (patch) => ({ patch })];

test('an app changes a key before or after the first words, and as many Undos leave none of its words', async () => {
  for (const [key, block] of /** @type {[string, any][]} */ ([['caption', PICTURE],
    ['caption', { ...PICTURE, label: OLD }], ['alt', { type: 'image', src: SRC, caption: OLD, label: OLD }],
    ['text', { type: 'paragraph', name: OLD }],
    ['heading', { type: 'heading', level: 2, title: OLD }], ['label', { type: 'action', href: '/go', title: OLD }]])) {
    for (const spelled of SPELLINGS) for (const other of ['caption', 'alt', 'label', 'title', 'name', key]) {
      for (const order of [[{ [other]: 'Changed' }, null], [null, { [other]: 'Changed' }]]) {
        const start = page(block), { el, errors, host } = app(start);
        let steps = 0;
        for (const change of order) {
          if (el.apply({ op: 'patch-block', id: 'p1', ...change ? spelled(change) : { set: { [key]: 'New words' } } }))
            steps++;
          await setImmediate();
        }
        for (let left = steps; left; left--) {
          ok(el.undo(), JSON.stringify(errors));
          await setImmediate();
        }
        const what = JSON.stringify([block, order, spelled({})]);
        deepEqual(el.section, host.page, what);
        const { [key]: words, ...rest } = host.page.blocks[1];
        // Of a picture an app's own first alt text or caption leaves an empty one too.
        for (const first of ['alt', 'caption'])
          if (rest[first] === '' && block[first] === undefined) delete rest[first];
        deepEqual(rest, start.blocks[1], what);
        ok(words === undefined || words === (block.name ?? ''), `${what}: ${words}`);
      }
    }
  }
});

test('first words over a title or a label an app has changed are refused, and Undo brings the older back', async () => {
  for (const [key, block, older] of /** @type {[string, any, string][]} */ ([
    ['heading', { type: 'heading', level: 2, title: OLD }, 'title'],
    ['label', { type: 'action', href: '/go', title: OLD }, 'title'],
    ['heading', { type: 'heading', level: 2, label: OLD }, 'label'],
    ['text', { type: 'paragraph', label: OLD }, 'label'], ['caption', { ...PICTURE, label: OLD }, 'label'],
  ])) {
    const start = page(block), { el, errors, host } = app(start);
    ok(el.apply({ op: 'patch-block', id: 'p1', patch: { [older]: 'Changed' } }), JSON.stringify(errors));
    await setImmediate();
    equal(el.apply({ op: 'patch-block', id: 'p1', set: { [key]: 'New words' } }), false);
    equal(errors[0].code, 'patch');
    ok(el.undo());
    await setImmediate();
    deepEqual([el.section, host.page], [start, start]);
  }
  // A name can't be changed in either way.
  for (const block of [{ type: 'heading', level: 2, name: OLD }, { type: 'paragraph', name: OLD }]) {
    for (const spelled of SPELLINGS) {
      const { el, host } = app(page(block));
      equal(el.apply({ op: 'patch-block', id: 'p1', ...spelled({ name: 'Changed' }) }), false);
      deepEqual(host.sent, []);
    }
  }
});

test('what has no empty form is still refused before it is sent', () => {
  for (const [block, set] of /** @type {[any, any][]} */ ([
    [{ type: 'heading', level: 2, heading: 'Words' }, { anchor: 'new' }],
    [{ type: 'figure', caption: '' }, { src: '/favicon.svg', width: 40, height: 30 }],
  ])) {
    const { el, errors, host } = app(page(block));
    equal(el.apply({ op: 'patch-block', id: 'p1', set }), false, JSON.stringify(set));
    equal(errors[0].code, 'patch');
    deepEqual(host.sent, []);
  }
});

test('a page of our own still gets the key taken away', () => {
  const start = page(PICTURE), { el } = app(start, '0.1');
  el.accept = null;
  ok(el.apply({ op: 'patch-block', id: 'p1', set: { caption: 'New words' } }));
  ok(el.undo());
  deepEqual(el.section, start);
});
