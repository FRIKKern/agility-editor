// A Reset, or an Undo reset, the server failed at, though it said why: it may be done or not, and the page says so
// (src/chrome/save-words.js). Leaving asks until that is settled, and the next save is right in both cases. Only a
// refusal that comes before anything is written says that the page is unchanged. Whole, and without a browser.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { ownPage, settled } from '../test-support/own-page.mjs';

const MAYBE = 'It isn’t clear whether the page was reset.', STILL = 'Your edits are still here. Retry save keeps them.';
const SECOND = 'Another paragraph';
const NO = (/** @type {unknown} */ how) => how === 'denied' ? 'You may not.' : 'Not now.';
/** What the server does, what the page says of it, and whether it was stored.
 * @type {[any, string, boolean][]} */
const FAILS = [
  ['reason', 'It went wrong.', true], // 500 and a reason, after it was stored
  ['no', 'The disk is full.', false], // the same, before
  [503, 'Not now.', false],
  ['proxy', 'There was no answer.', false], // 5xx without a reason
  ['after', 'There was no answer.', true],
  ['before', 'There was no answer.', false],
];

/** Check the failure before a later action can hide it. @param {any} p @param {any} how */
async function answered(p, how) {
  equal(p.s.waiting(), 1);
  await p.s.answer(how);
  if (FAILS.some(([answer]) => answer === how)) {
    ok(p.line().includes('isn’t clear'), p.line());
    equal(p.asks(), true);
  }
  return p;
}

/** One edit saved, and a Reset the server answers so. @param {any} t @param {any} how */
async function failed(t, how) {
  const p = await ownPage(t);
  await p.write('h1', ' mine');
  await p.s.settle();
  await p.reset();
  return answered(p, how);
}
/** @param {any} p @param {string[]} want */
function allSaved(p, want) {
  deepEqual([p.words(), p.stored(), p.asks()], [want, want, false]);
  ok(!/isn’t clear|Retry save|somewhere else/.test(p.line()), p.line());
}

for (const [how, why, reset] of FAILS) {
  const name = `a Reset that fails (${how}, ${reset ? 'stored' : 'not stored'})`;
  test(`${name}: it isn’t clear, the reason is said, and leaving asks`, async (t) => {
    const p = await failed(t, how);
    deepEqual([p.stored()[0], p.words()], [reset ? 'Draft' : 'Draft mine', ['Draft mine', SECOND]]);
    equal(p.line(), `${MAYBE} ${why} ${STILL} [Retry save]`);
    equal(p.asks(), true);
  });

  test(`${name}, and Retry save: the page is kept, and the warning goes`, async (t) => {
    const p = await failed(t, how);
    ok(await p.press(p.byId('retry-save')));
    await p.s.settle();
    allSaved(p, ['Draft mine', SECOND]);
  });

  test(`${name}, and the author writes on: every word is stored, and the warning goes`, async (t) => {
    const p = await failed(t, how);
    await p.write('p1', ' NEW');
    await p.s.settle();
    allSaved(p, ['Draft mine', `${SECOND} NEW`]);
  });

  test(`${name}, and then somebody else’s page: it is never written over`, async (t) => {
    const p = await failed(t, how);
    p.s.theirs('Theirs');
    await p.write('p1', ' NEW');
    await p.s.settle();
    deepEqual([p.stored()[0], p.words(), p.asks()], ['Theirs', ['Draft mine', `${SECOND} NEW`], true]);
    ok(/changed somewhere else/.test(p.line()), p.line());
  });

  test(`${name}, and a second Reset: it asks once, resets, and Undo reset has the page`, async (t) => {
    const p = await failed(t, how);
    await p.press(p.byId('reset'));
    ok(p.question());
    await p.say('reset');
    equal(p.question(), '', 'once');
    await p.s.settle();
    allSaved(p, ['Draft', SECOND]);
    await p.press(p.undoButton());
    await p.s.settle();
    allSaved(p, ['Draft mine', SECOND]);
  });

  test(`${name}, with words in an open form: they stay, and are stored once they are applied`, async (t) => {
    const p = await ownPage(t);
    await p.write('h1', ' mine');
    await p.s.settle();
    await p.reset();
    // Beside the canvas nothing is taken while the answer is on its way.
    p.editor.focusBlock('p1');
    await settled();
    p.field('text').focus();
    await p.type(' EARLY');
    equal(p.field('text').value, SECOND);
    await answered(p, how);
    p.field('text').focus();
    await p.type(' LATE');
    equal(p.asks(), true);
    p.field('text').blur();
    await settled();
    await p.s.settle();
    allSaved(p, ['Draft mine', `${SECOND} LATE`]);
  });
}

test('it fails twice: it is still not clear, said once, and with the new reason', async (t) => {
  const p = await failed(t, 'no');
  await p.reset();
  await p.s.answer(); // It reads what became of the first.
  await p.s.answer(503);
  equal(p.line(), `${MAYBE} Not now. ${STILL} [Retry save]`);
  equal(p.asks(), true);
  await p.press(p.byId('retry-save'));
  await p.s.settle();
  allSaved(p, ['Draft mine', SECOND]);
});

test('it fails, and the next Reset is surely refused: the page is unchanged, and leaving still asks', async (t) => {
  const p = await failed(t, 'no');
  await p.reset();
  await p.s.answer(); // It reads what became of the first: nothing.
  await p.s.answer('denied');
  equal(p.line(), 'Could not reset the page. The page is unchanged. You may not. [Retry save]');
  deepEqual([p.words(), p.asks()], [['Draft mine', SECOND], true]);
  await p.press(p.byId('retry-save'));
  await p.s.settle();
  allSaved(p, ['Draft mine', SECOND]);
});

for (const how of /** @type {const} */ (['no', 'reason'])) {
  test(`it fails (${how}), and the next save is refused: the words stay, and Retry save keeps them`, async (t) => {
    const p = await failed(t, how);
    await p.write('p1', ' NEW');
    await p.s.answer(); // It reads what became of the Reset.
    await p.s.answer('denied');
    equal(p.line(), 'Draft not saved. Your edits are still here. You may not. [Retry save]');
    deepEqual([p.words(), p.asks()], [['Draft mine', `${SECOND} NEW`], true]);
    await p.press(p.byId('retry-save'));
    await p.s.settle();
    allSaved(p, ['Draft mine', `${SECOND} NEW`]);
  });
}

for (const how of /** @type {const} */ ([400, 403, 422, 'denied'])) {
  test(`a Reset that is surely refused (${how}): the page is unchanged, and leaving is free`, async (t) => {
    const p = await failed(t, how);
    equal(p.line(), `Could not reset the page. The page is unchanged. ${NO(how)}`);
    deepEqual([p.words(), p.stored(), p.asks()], [['Draft mine', SECOND], ['Draft mine', SECOND], false]);
  });
}

test('a save that failed for good, and then a Reset the server fails at: both are said, and Retry save keeps the words',
  async (t) => {
    const p = await ownPage(t);
    await p.write('h1', ' mine');
    await p.s.answer('denied');
    await p.reset();
    await p.s.answer('reason');
    equal(p.stored()[0], 'Draft');
    equal(p.line(), `${MAYBE} It went wrong. Draft not saved. Your edits are still here. You may not. [Retry save]`);
    equal(p.asks(), true);
    await p.press(p.byId('retry-save'));
    await p.s.settle();
    allSaved(p, ['Draft mine', SECOND]);
  });

const UNDO_MAYBE = 'It isn’t clear whether the reset was undone.';
/** One edit saved, reset, and an Undo reset the server answers so. @param {any} t @param {any} how */
async function undoFailed(t, how) {
  const p = await ownPage(t);
  await p.write('h1', ' mine');
  await p.s.settle();
  await p.reset();
  await p.s.settle();
  await p.press(p.undoButton());
  return answered(p, how);
}

for (const [how, why, undone] of FAILS) {
  const name = `an Undo reset that fails (${how}, ${undone ? 'stored' : 'not stored'})`;
  test(`${name}: it isn’t clear, the reason is said, and leaving asks`, async (t) => {
    const p = await undoFailed(t, how);
    deepEqual([p.stored()[0], p.words()], [undone ? 'Draft mine' : 'Draft', ['Draft', SECOND]]);
    equal(p.line(), `${UNDO_MAYBE} ${why} Press Undo reset again. [Undo reset]`);
    equal(p.asks(), true);
  });

  test(`${name}, and pressed again: it is undone without a question, and the warning goes`, async (t) => {
    const p = await undoFailed(t, how);
    await p.press(p.undoButton());
    equal(p.question(), '');
    await p.s.settle();
    allSaved(p, ['Draft mine', SECOND]);
  });

  test(`${name}, and the author writes on: every word is stored, and Undo reset is still there`, async (t) => {
    const p = await undoFailed(t, how);
    await p.write('p1', ' NEW');
    await p.s.settle();
    allSaved(p, ['Draft', `${SECOND} NEW`]);
    await p.press(p.undoButton());
    ok(p.question(), 'it asks for what was written since');
    await p.say('undo');
    await p.s.settle();
    allSaved(p, ['Draft mine', SECOND]);
  });

  test(`${name}, and then somebody else’s page: it is never written over`, async (t) => {
    const p = await undoFailed(t, how);
    p.s.theirs('Theirs');
    await p.write('p1', ' NEW');
    await p.s.settle();
    deepEqual([p.stored()[0], p.words(), p.asks()], ['Theirs', ['Draft', `${SECOND} NEW`], true]);
    ok(/changed somewhere else/.test(p.line()), p.line());
  });

  test(`${name}, with words written beside the canvas: none meanwhile, and those after are stored`, async (t) => {
    const p = await undoFailed(t, 'before');
    await p.press(p.undoButton());
    p.editor.focusBlock('p1');
    await settled();
    p.field('text').focus();
    await p.type(' EARLY');
    equal(p.field('text').value, SECOND);
    await p.s.answer(); // It reads what became of the first.
    await answered(p, how);
    p.field('text').focus();
    await p.type(' LATE');
    equal(p.asks(), true);
    p.field('text').blur();
    await settled();
    await p.s.settle();
    allSaved(p, ['Draft', `${SECOND} LATE`]);
  });
}

for (const how of /** @type {const} */ ([400, 403, 422, 'denied'])) {
  test(`an Undo reset that is surely refused (${how}): the page is unchanged, and leaving is free`, async (t) => {
    const p = await undoFailed(t, how);
    equal(p.line(), `Could not undo the reset. The page is unchanged. ${NO(how)} [Undo reset]`);
    deepEqual([p.words(), p.stored(), p.asks()], [['Draft', SECOND], ['Draft', SECOND], false]);
  });
}

for (const how of /** @type {const} */ (['no', 'reason'])) {
  test(`Reset after an uncertain Undo reset (${how}) keeps the original edits for Undo`, async (t) => {
    const p = await undoFailed(t, how);
    await p.reset(false);
    const question = p.question();
    await p.say('reset');
    await p.s.settle();
    allSaved(p, ['Draft', SECOND]);
    ok(await p.press(p.undoButton()));
    await p.s.settle();
    allSaved(p, ['Draft mine', SECOND]);
    equal(question, 'Any edits restored on the server will be removed. '
      + 'Undo reset still brings back the page from before the last Reset.');
  });

  test(`a save that failed, and then an Undo reset the server fails at (${how}): both are said, and the words stay`,
    async (t) => {
      const p = await ownPage(t);
      await p.write('h1', ' mine');
      await p.s.settle();
      await p.reset();
      await p.s.settle();
      await p.write('p1', ' NEW');
      await p.s.answer('no');
      await p.press(p.undoButton());
      await p.say('undo');
      await p.s.answer(); // It reads what became of the save.
      await p.s.answer(how);
      const why = how === 'no' ? 'The disk is full.' : 'It went wrong.';
      ok(p.line().startsWith(`${UNDO_MAYBE} ${why} Draft not saved. Your edits are still here.`), p.line());
      ok(p.line().includes('[Retry save]'), p.line());
      equal(p.asks(), true);
      await p.press(p.byId('retry-save'));
      await p.s.settle();
      allSaved(p, ['Draft', `${SECOND} NEW`]);
    });
}

/** It reads what became of the last change, and then this one is answered so. @param {any} p @param {any} how */
const next = async (p, how) => { await p.s.answer(); await p.s.answer(how); };

for (const how of ['refused', 'too big']) {
  test(`Undo reset fails, a save is ${how}, Undo reset fails: the words still count as not saved`, async (t) => {
    const p = await undoFailed(t, 'no');
    if (how === 'refused') {
      await p.write('p1', ' NEW');
      await next(p, 400);
    } else p.editor.apply({ op: 'patch-block', id: 'p1', patch: { text: 'y'.repeat(1100000) } });
    await settled();
    const [said] = p.line().split(' [');
    ok(said.startsWith('Draft not saved. Your edits are still here.'), said);
    await p.press(p.undoButton());
    await p.say('undo');
    await next(p, 'no');
    equal(p.line(), `${UNDO_MAYBE} The disk is full. ${said} [Retry save] [Undo reset]`);
  });
}

test('Reset fails, a save fails, and each Reset after it says so too', async (t) => {
  const p = await failed(t, 'no'), no = 'Could not reset the page. The page is unchanged. You may not.';
  await p.write('p1', ' NEW');
  await next(p, 'no');
  const said = p.line();
  ok(said.startsWith('Draft not saved.'), said);
  for (const [how, first] of [['denied', no], ['no', `${MAYBE} The disk is full.`], ['denied', no]]) {
    await p.reset();
    await next(p, how);
    equal(p.line(), `${first} ${said}`);
  }
});

for (const [name, saved, ask] of /** @type {[string, any, (p: any) => Promise<any>][]} */ ([
  ['Undo reset can’t read the page', 'no', async (p) => { await p.press(p.undoButton()); await p.say('undo'); }],
  ['Undo reset gets no answer', 'denied', async (p) => { await p.press(p.undoButton()); await p.say('undo'); }],
  ['Reset can’t read the page', 'no', (p) => p.reset()],
])) {
  test(`a save fails, ${name}, and Undo reset fails: Retry save is there, and stores the words`, async (t) => {
    const p = await ownPage(t);
    await p.write('h1', ' mine');
    await p.s.settle();
    await p.reset();
    await p.s.settle();
    await p.write('p1', ' NEW');
    await p.s.answer(saved);
    await ask(p);
    await p.s.answer('before');
    ok(p.line().includes('There was no answer. Draft not saved.'), p.line());
    ok(p.line().includes('[Retry save]'), p.line());
    ok(!p.line().includes('tries again by itself'), p.line());
    await p.press(p.undoButton());
    await p.say('undo');
    await next(p, 'no');
    ok(p.line().startsWith(`${UNDO_MAYBE} The disk is full. Draft not saved.`), p.line());
    ok(p.line().includes('[Retry save]'), p.line());
    await p.press(p.byId('retry-save'));
    await p.s.settle();
    allSaved(p, ['Draft', `${SECOND} NEW`]);
  });
}
