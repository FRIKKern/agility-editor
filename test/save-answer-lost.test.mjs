// A save on Agility's own page that hangs, or that is stored while its answer is lost, whole and without a browser. The
// author is never stuck: what is written afterwards is stored, their own save isn't taken for somebody else's, and
// somebody else's still is (docs/TEXT-OWNER.md, rule 7).
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { LIMIT } from '../src/chrome/standalone-request.js';
import { ownPage, settled } from '../test-support/own-page.mjs';

const NOT_SAVED = 'Draft not saved. Your edits are still here. Couldn’t reach the editor’s server. '
  + 'The page also tries again by itself. [Retry save]';
const ELSEWHERE = /changed somewhere else/, SECOND = 'Another paragraph';
/** The last request the page made. */
const last = () => /** @type {any} */ (globalThis.fetch).mock.calls.at(-1).arguments[1];

/** A page whose clock the test sets. @param {any} t */
async function open(t) {
  const p = await ownPage(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const wait = async (/** @type {number} */ ms) => { t.mock.timers.tick(ms); await settled(); };
  return { ...p, wait, giveUp: () => wait(LIMIT + 2000), retry: () => p.press(p.byId('retry-save')) };
}
/** Everything is stored once, nobody is blamed, and leaving is free. @param {any} p @param {string[]} want */
function good(p, want) {
  deepEqual([p.words(), p.stored(), p.asks()], [want, want, false]);
  ok(!ELSEWHERE.test(p.line()), p.line());
}

test('a save that hangs ends: the page says so, and Retry save stores all that was written since', async (t) => {
  const p = await open(t);
  await p.write('h1', ' mine');
  await p.write('p1', ' too');
  equal(p.line(), 'Saving…');
  await p.wait(LIMIT - 1000);
  equal(p.line(), 'Saving…', 'a slow answer is waited for');
  ok(p.byId('check').hasAttribute('disabled'), 'nothing is checked meanwhile');
  const { signal } = last();
  await p.wait(3000);
  equal(p.line(), NOT_SAVED);
  equal(signal.aborted, true, 'its connection is given back to the browser');
  deepEqual([p.asks(), p.byId('check').hasAttribute('disabled')], [true, true]);
  await p.write('p1', ' and more', '');
  await p.retry();
  // The first never got there.
  await p.s.answer('before');
  await p.s.settle();
  good(p, ['Draft mine', `${SECOND} too and more`]);
});

test('an open text stays open, with its words and its cursor, as a hanging save ends', async (t) => {
  const p = await open(t);
  await p.write('h1', ' mine');
  await p.write('p1', ' half', '');
  const box = p.at();
  box.setSelectionRange(3, 5);
  await p.giveUp();
  equal(p.line(), NOT_SAVED);
  deepEqual([p.at() === box, box.isConnected, box.value, box.selectionStart, box.selectionEnd],
    [true, true, `${SECOND} half`, 3, 5]);
});

test('a big page gets longer', async (t) => {
  const p = await open(t);
  await p.write('h1', ` ${'x'.repeat(3)}`);
  await p.s.settle();
  p.editor.apply({ op: 'patch-block', id: 'p1', patch: { text: 'y'.repeat(200000) } });
  await settled();
  await p.wait(LIMIT + 10000);
  equal(p.line(), 'Saving…');
  await p.wait(12000);
  equal(p.line(), NOT_SAVED);
});

// 900 kB at 25 kB/s takes 36 seconds, there or back.
const BIG = 'y'.repeat(900000), SLOW = LIMIT + 6000;
/** A page with that much in it, stored. @param {any} t */
async function big(t) {
  const p = await open(t);
  p.editor.apply({ op: 'patch-block', id: 'p1', patch: { text: BIG } });
  await settled();
  await p.s.settle();
  equal(p.stored()[1], BIG);
  /** The answer that comes after that time, and not before. */
  const slowly = async (/** @type {any} */ how = '') => {
    equal(p.s.waiting(), 1);
    await p.wait(SLOW);
    ok(!last()?.signal.aborted, 'it is still waited for');
    await p.s.answer(how);
  };
  return { ...p, slowly };
}

test('a big page on a slow line: Undo reset brings it all back at the first press', async (t) => {
  const p = await big(t);
  await p.reset();
  await p.s.settle();
  equal(p.stored()[1], SECOND);
  await p.press(p.undoButton());
  equal(p.s.asked.at(-1), 'PUT /api/draft');
  await p.slowly();
  equal(p.s.waiting(), 0);
  ok(p.line().startsWith('Reset undone'), p.line());
  good(p, ['Draft', BIG]);
});

test('a big page on a slow line: a lost answer is sorted out, though the page takes long to read', async (t) => {
  const p = await big(t);
  await p.write('h1', ' mine');
  await p.slowly('after');
  await p.write('h1', ' too');
  await p.slowly();
  equal(p.s.asked.at(-1), 'GET /api/draft');
  await p.slowly();
  equal(p.s.asked.at(-1), 'PUT /api/draft');
  await p.slowly();
  good(p, ['Draft mine too', BIG]);
});

test('a big page is not waited for longer each time it is tried', async (t) => {
  const p = await big(t);
  for (const letter of 'abcd') {
    await p.write('h1', letter);
    await p.s.answer('before');
  }
  await p.reset();
  equal(p.s.asked.at(-1), 'GET /api/draft');
  await p.wait(100000);
  equal(p.byId('draft-error').textContent.startsWith('The page wasn’t reset.'), true, p.line());
});

test('a big page on a slow line: Reset asks what the server has, and waits for that too', async (t) => {
  const p = await big(t);
  await p.write('h1', ' mine');
  await p.slowly('after');
  await p.reset();
  equal(p.s.asked.at(-1), 'GET /api/draft');
  await p.slowly();
  await p.s.settle();
  good(p, ['Draft', SECOND]);
});

test('Load the newer version, when it hangs, gives its connection back, and never ends the next Load', async (t) => {
  const p = await open(t);
  p.s.theirs('Theirs');
  await p.write('h1', ' mine');
  await p.s.settle();
  const load = async () => {
    await p.press(p.byId('load-newer'));
    await p.say('load');
    equal(p.s.asked.at(-1), 'GET /api/draft');
    return last().signal;
  };
  const first = await load();
  await p.wait(LIMIT - 1000);
  equal(first.aborted, false, 'a slow answer is waited for');
  await p.wait(2000);
  equal(first.aborted, true);
  const said = p.byId('draft-error').textContent;
  ok(said.startsWith('Could not load the newer version. The page is unchanged. Couldn’t reach the editor’s'), said);
  equal(p.words()[0], 'Draft mine');
  const next = await load();
  await p.wait(LIMIT - 1000);
  equal(next.aborted, false);
  // The first one still has no answer.
  await p.s.answer('', 1);
  good(p, ['Theirs', SECOND]);
  await p.wait(2 * LIMIT);
  equal(next.aborted, false, 'a page that has come is not given up');
  await p.s.settle();
  good(p, ['Theirs', SECOND]);
});

test('a big page on a slow line: Load the newer version waits for it', async (t) => {
  const p = await big(t);
  p.s.theirs('Theirs');
  await p.write('h1', ' mine');
  await p.s.settle();
  ok(ELSEWHERE.test(p.line()), p.line());
  await p.press(p.byId('load-newer'));
  await p.say('load');
  equal(p.s.asked.at(-1), 'GET /api/draft');
  await p.slowly();
  good(p, ['Theirs', BIG]);
});

const NEXT = /** @type {const} */ ({
  'Retry save': [(/** @type {any} */ p) => p.retry(), ['Draft mine', SECOND]],
  'the next edit': [(/** @type {any} */ p) => p.write('p1', ' on'), ['Draft mine', `${SECOND} on`]],
  'Undo': [(/** @type {any} */ p) => p.pressBar('Undo'), ['Draft', SECOND]],
});
for (const [name, [next, want]] of Object.entries(NEXT)) for (const how of /** @type {const} */ (['after', 'cut'])) {
  test(`stored, and the answer is lost (${how}): ${name} goes on from there`, async (t) => {
    const p = await open(t);
    await p.write('h1', ' mine');
    await p.s.answer(how);
    deepEqual([p.stored()[0], p.asks()], ['Draft mine', true]);
    await next(p);
    await p.s.settle();
    good(p, [...want]);
    equal(p.s.page.rev, name === 'Retry save' ? '2' : '3', 'and the same page is not written twice');
    await p.write('p1', ' after');
    await p.s.settle();
    good(p, [want[0], `${want[1]} after`]);
  });
}

test('the browser sends the save again by itself, and the server refuses the second: nobody is blamed', async (t) => {
  const p = await open(t);
  await p.write('h1', ' mine');
  await p.write('p1', ' meanwhile');
  await p.s.answer('twice');
  await p.s.settle();
  good(p, ['Draft mine', `${SECOND} meanwhile`]);
});

test('a save arrives after the page gave it up, before the next one', async (t) => {
  const p = await open(t);
  await p.write('h1', ' mine');
  await p.giveUp();
  await p.write('p1', ' on');
  equal(p.s.waiting(), 2);
  await p.s.answer();
  equal(p.stored()[0], 'Draft mine', 'it is stored now');
  equal(p.s.page.rev, '2');
  await p.s.settle();
  good(p, ['Draft mine', `${SECOND} on`]);
});

test('and after it: the server refuses the late one, and nothing goes back', async (t) => {
  const p = await open(t);
  await p.write('h1', ' mine');
  await p.giveUp();
  await p.write('p1', ' on');
  await p.s.answer('', 1);
  await p.s.settle();
  good(p, ['Draft mine', `${SECOND} on`]);
  equal(p.s.page.rev, '2');
});

test('the page can’t be read after a refusal: Retry save is offered, and it goes on', async (t) => {
  for (const how of /** @type {const} */ (['before', 'no', 'hangs'])) {
    const p = await open(t);
    await p.write('h1', ' mine');
    await p.s.answer('after');
    await p.write('p1', ' on');
    await p.s.answer();
    equal(p.s.asked.at(-1), 'GET /api/draft');
    if (how === 'hangs') await p.giveUp(); else await p.s.answer(how);
    ok(p.line().startsWith('Draft not saved. Your edits are still here.'), p.line());
    ok(p.line().endsWith('[Retry save]'));
    deepEqual([p.asks(), p.words()], [true, ['Draft mine', `${SECOND} on`]]);
    await p.retry();
    await p.s.settle();
    good(p, ['Draft mine', `${SECOND} on`]);
    t.mock.timers.reset();
  }
});

for (const how of /** @type {const} */ (['before', 'after'])) {
  test(`somebody else saves after a save without an answer (${how}): that is a conflict, and stays`, async (t) => {
    const p = await open(t);
    await p.write('h1', ' mine');
    await p.s.answer(how);
    p.s.theirs('Theirs');
    const { rev } = p.s.page;
    await p.write('p1', ' on');
    await p.s.settle();
    ok(ELSEWHERE.test(p.line()), p.line());
    deepEqual([p.stored(), p.s.page.rev, p.asks()], [['Theirs', SECOND], rev, true]);
    deepEqual(p.words(), ['Draft mine', `${SECOND} on`]);
    await p.write('p1', ' still');
    await p.s.settle();
    equal(p.s.page.rev, rev, 'nothing is written over it');
  });
}

test('somebody else’s save that is nearly the same is still somebody else’s', async (t) => {
  for (const [what, change] of /** @type {[string, (page: any) => void][]} */ ([
    ['a word', (page) => { page.section.blocks[1].text += '.'; }],
    ['a place', (page) => { Object.values(page.section.layout.frames)[0].cols += 1; }],
    ['one more key', (page) => { page.section.blocks[0].note = ''; }],
    ['the order of the blocks', (page) => { page.section.blocks.reverse(); }],
    ['a field', (page) => { page.fields = [{ name: 'a', title: 'A', type: 'string' }]; }],
    ['a value', (page) => { page.values = { a: 'b' }; }],
  ])) {
    const p = await open(t);
    await p.write('h1', ' mine');
    await p.s.answer('after');
    change(p.s.page);
    const before = structuredClone(p.s.page);
    await p.write('p1', ' on');
    await p.s.settle();
    ok(ELSEWHERE.test(p.line()), what);
    deepEqual(p.s.page, before, what);
    t.mock.timers.reset();
  }
});

test('Reset after a hanging save that arrives in the middle of it: the page is reset, and Undo reset has it all',
  async (t) => {
    const p = await open(t);
    await p.write('h1', ' mine');
    await p.giveUp();
    await p.reset();
    equal(p.s.asked.at(-1), 'GET /api/draft', 'it is asked first what the server has');
    await p.s.answer('', 1);
    equal(p.s.asked.at(-1), 'POST /api/reset');
    await p.s.answer();
    equal(p.stored()[0], 'Draft mine', 'the late save');
    await p.s.settle();
    good(p, ['Draft', SECOND]);
    await p.press(p.undoButton());
    await p.s.settle();
    good(p, ['Draft mine', SECOND]);
  });

test('a Reset that arrives after the page was read: the author’s words go on top, and nobody is blamed', async (t) => {
  const p = await open(t);
  await p.write('h1', ' mine');
  await p.s.settle();
  await p.reset();
  await p.giveUp();
  await p.retry();
  await p.s.answer('', 1);
  await p.s.answer();
  equal(p.stored()[0], 'Draft');
  await p.s.settle();
  good(p, ['Draft mine', SECOND]);
});
