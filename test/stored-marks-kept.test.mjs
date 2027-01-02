// An app's page has a paragraph with marks the editor may not know how to write. Whatever the author does around it, each
// word and each mark is stored as it was, in the spelling it had: nothing is tidied, renamed or dropped on the way.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { initialPage, service } from '../test-support/field-flow-service.mjs';
import { article, open as openArticle } from '../test-support/held-article.mjs';
import { quiet, view } from '../test-support/held-saves.mjs';

const { document } = view;
const plain = (/** @type {string} */ id, /** @type {string} */ text) => ({ id, type: 'paragraph', text });
/** The two ways the words are stored. @type {Record<string, (type: string) => any>} */
const WAYS = {
  'a document': (type) => ({ blocks: [{ type: 'paragraph', content: [{ type: 'text', text: 'Some ', marks: [] },
    { type: 'text', text: 'marked', marks: [{ type }] }, { type: 'text', text: ' words' }] }] }),
  'a list of runs': (type) => [{ type: 'text', value: 'Some ' }, { type: 'text', value: 'marked', marks: [type] },
    { type: 'text', value: ' words', marks: [{ type }] }],
};

/** One column: two plain paragraphs, the marked one and two more. @param {unknown} content */
function story(content) {
  const page = initialPage(), [section] = page.sections;
  section.blocks = /** @type {any} */ ([plain('a', 'One'), plain('b', 'Two'), { id: 'r', type: 'paragraph', content },
    plain('c', 'Three'), plain('d', 'Four')]);
  page.readingOrder = section.blocks.map(({ id }) => id);
  section.layout = /** @type {any} */ ({ mode: 'place', article: true, compactOrder: 'article', relations: [],
    grid: { row: 'token:row.m', gap: 'token:gap.m' }, frames: { wide: { cols: 24, ref: true,
      places: Object.fromEntries(page.readingOrder.map((id, i) => [id, { area: [i + 1, 5, i + 2, 21] }])) } } });
  return page;
}

for (const [way, stored] of Object.entries(WAYS)) for (const type of ['strong', 'bold', 'italic', 'em']) {
  test(`${type} in ${way} stays as it is through edits around it, Undo, Redo and a save`, async (t) => {
    const content = stored(type), backend = service(story(content)), main = document.createElement('main');
    document.body.replaceChildren(main);
    const mounted = await mountAgilityEditor(main, { barkpark: backend.options }), { editor } = mounted;
    t.after(mounted.destroy);
    const before = editor.section, kept = { id: 'r', type: 'paragraph', content: structuredClone(content) };
    const ids = () => editor.section.blocks.map(({ id }) => id).join('');
    const drawn = () => editor.querySelector('[data-block-id=r] p')?.innerHTML, looks = drawn();
    match(looks ?? '', /Some .*marked.* words/);
    const same = (/** @type {string} */ when) => {
      deepEqual(editor.section.blocks.find(({ id }) => id === 'r'), kept, when);
      equal(drawn(), looks, when);
    };
    const box = () => /** @type {any} */ (document.activeElement);
    const key = async (/** @type {string} */ name) => {
      box().dispatchEvent(new view.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
      await quiet();
    };
    /** Opens a plain text with the caret at one end. */
    const open = async (/** @type {string} */ id, end = true) => {
      editor.focusBlock(id);
      await quiet();
      await key('Enter');
      equal(box().localName, 'textarea');
      const at = end ? box().value.length : 0;
      box().setSelectionRange(at, at);
    };
    same('opened');

    await open('b');
    box().setRangeText('!', 3, 3, 'end');
    box().dispatchEvent(new view.Event('input', { bubbles: true }));
    await key('Escape');
    equal(editor.section.blocks[1].text, 'Two!');
    same('the one above is edited');

    await open('b', false);
    await key('Backspace');
    deepEqual([ids(), editor.section.blocks[0].text], ['arcd', 'OneTwo!']);
    same('the two above are joined');
    await key('Escape');

    // It can't be joined with either neighbour.
    await open('a');
    await key('Delete');
    await key('Escape');
    await open('c', false);
    await key('Backspace');
    await key('Escape');
    equal(ids(), 'arcd');
    same('joining it is refused');

    editor.focusBlock('c');
    await quiet();
    ok(editor.deleteBlock());
    await quiet();
    equal(ids(), 'ard');
    same('the one below is deleted');
    const after = editor.section;

    editor.focusBlock('r');
    await quiet();
    ok(editor.deleteBlock());
    await quiet();
    equal(ids(), 'ad');
    mounted.undo();
    await quiet();
    same('it is deleted itself, and is back');
    deepEqual(editor.section, after);

    for (const want of ['arcd', 'abrcd', 'abrcd']) {
      mounted.undo();
      await quiet();
      equal(ids(), want);
      same(`Undo to ${want}`);
    }
    deepEqual(editor.section, before);
    for (let i = 0; i < 3; i++) {
      mounted.redo();
      await quiet();
      same('Redo');
    }
    deepEqual(editor.section, after);

    await mounted.save();
    equal(backend.posts.length, 1);
    const [saved] = backend.page.sections;
    deepEqual(saved, after);
    deepEqual(saved.blocks.find(({ id }) => id === 'r'), kept, 'saved');
    await mounted.reopen();
    same('opened again');
  });

  test(`a copy of a paragraph with ${type} in ${way} has the same words and marks`, (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const page = article(3), content = stored(type);
    page.layout.article = false;
    page.blocks[1] = /** @type {any} */ ({ id: 'b1', type: 'paragraph', content });
    const { editor, canvas, hand, node } = openArticle(t, 3, { page }), before = editor.section;
    editor.select(['b1']);
    hand.send(node('b1'), 'pointerdown', { x: 150, y: 220 }, { buttons: 1, altKey: true });
    hand.send(canvas, 'pointermove', { x: 180, y: 220 }, { buttons: 1, altKey: true });
    hand.send(canvas, 'pointerup', { x: 180, y: 220 }, { altKey: true });
    t.mock.timers.tick(50);
    const { blocks } = editor.section, [copy] = blocks.filter((/** @type {any} */ { id }) => id === 'b1-copy');
    equal(blocks.length, 4);
    deepEqual(copy.content, stored(type));
    deepEqual(blocks.filter((/** @type {any} */ { id }) => id !== 'b1-copy'), before.blocks);
    equal(editor.undo(), true);
    deepEqual(editor.section, before);
  });
}
