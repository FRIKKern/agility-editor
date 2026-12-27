// Load the newer version shows the page as the server has it, with what somebody else wrote, also when "Edit
// paragraph", a panel field or an open text was in use in the same block. Cancel in its question keeps the author's
// own words.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { ownPage, settled } from '../test-support/own-page.mjs';

const THEIRS = 'What somebody else wrote';
/** @typedef {Awaited<ReturnType<typeof ownPage>>} Page */
/** Where the words are, and how the author gets there. @type {Record<string, { open: (p: Page) => Promise<any>,
 * box: (p: Page) => any }>} */
const PLACES = {
  'Edit paragraph': {
    async open(p) {
      p.editor.select(['h1']);
      await settled();
      const button = p.document.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]');
      /** @type {any} */ (button).click();
    },
    box: (p) => p.document.querySelector('[aria-label="Edit paragraph"] textarea'),
  },
  'a panel field': {
    async open(p) {
      p.editor.focusBlock('h1');
      await settled();
      p.field('text').focus();
    },
    box: (p) => p.field('text'),
  },
  'an open text': {
    async open(p) {
      p.editor.focusBlock('h1');
      await settled();
      await p.key('Enter');
    },
    box: (p) => p.document.querySelector('[data-slot=agility-text]'),
  },
};

/** The server has refused a save, as somebody else has written in the first block. Nothing on the page is unsaved.
 * @param {any} t */
async function conflict(t) {
  const p = await ownPage(t);
  equal(p.document.querySelectorAll('[data-slot=agility-canvas]').length, 1, 'the page has one canvas');
  p.s.theirs(THEIRS);
  await p.write('p1', ' x');
  await p.s.settle();
  p.editor.undo();
  await settled();
  equal(p.editor.getAttribute('draft-unsaved'), 'conflict');
  deepEqual(p.words(), ['Draft', 'Another paragraph']);
  return p;
}
const sent = (/** @type {Page} */ p) => p.s.asked.filter((each) => !each.startsWith('GET')).length;

for (const [name, { open, box }] of Object.entries(PLACES)) {
  for (const back of [false, true]) {
    const where = back ? ', with the caret in it' : '';
    test(`${name}: Load shows the newer version as it is stored${where}`, async (t) => {
      const p = await conflict(t);
      await open(p);
      await settled();
      await p.type(' MINE');
      equal(box(p).value, 'Draft MINE');
      const before = sent(p), load = p.byId('load-newer');
      // By key, or by a script: focus stays in the box.
      if (back) load.dispatchEvent(new p.document.defaultView.CustomEvent('action', { bubbles: true }));
      else await p.press(load);
      await settled();
      await p.say('load');
      if (back) box(p)?.focus();
      await settled();
      await p.s.settle();
      await settled();
      await p.s.settle();
      deepEqual(p.words(), [THEIRS, 'Another paragraph']);
      deepEqual(p.stored(), [THEIRS, 'Another paragraph'], 'what somebody else wrote is still there');
      equal(sent(p) - before, 0, 'nothing is sent');
    });
  }
}

test('Edit paragraph: Cancel in Load’s question keeps the form as it was', async (t) => {
  const { open, box } = PLACES['Edit paragraph'], p = await conflict(t);
  await open(p);
  await settled();
  await p.type(' MINE');
  const was = box(p), before = sent(p);
  was.setSelectionRange(2, 4);
  await p.press(p.byId('load-newer'));
  equal(p.question(), 'Words you haven’t applied will be lost. Press Copy my edit first to keep them.');
  await p.say('');
  await p.s.settle();
  equal(box(p) === was, true, 'the same form is open');
  deepEqual([was.value, was.selectionStart, was.selectionEnd, was.readOnly], ['Draft MINE', 2, 4, false]);
  deepEqual([p.words()[0], p.stored()[0], sent(p) - before], ['Draft', THEIRS, 0]);
});

// The press takes focus out of these two, and that puts their words in the page: there they are the unsaved edit.
for (const name of ['a panel field', 'an open text']) {
  test(`${name}: Cancel in Load’s question keeps its words on the page`, async (t) => {
    const { open } = PLACES[name], p = await conflict(t);
    await open(p);
    await settled();
    await p.type(' MINE');
    const before = sent(p);
    await p.press(p.byId('load-newer'));
    equal(p.question(), 'Your unsaved edit will be lost. Press Copy my edit first to keep its words.');
    await p.say('');
    await p.s.settle();
    deepEqual([p.words()[0], p.stored()[0], sent(p) - before], ['Draft MINE', THEIRS, 0]);
    equal(p.editor.getAttribute('draft-unsaved'), 'conflict');
  });
}
