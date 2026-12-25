// Reset, Undo reset and Load on Agility's own page, whole and without a browser: no word of the author's is lost
// without a question, and the page never says "unchanged", "saved" or "brings them back" when that isn't so
// (docs/TEXT-OWNER.md, rules 3, 4 and 5).
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { LIMIT } from '../src/chrome/standalone-request.js';
import { ownPage, settled } from '../test-support/own-page.mjs';

const RESET_UNCLEAR = 'It isn’t clear whether the page was reset. There was no answer. Your edits are still here. '
  + 'Retry save keeps them.';
const UNDO_UNCLEAR = 'It isn’t clear whether the reset was undone. There was no answer. Press Undo reset again.';
const SINCE = 'The page from before Reset comes back. What you have written since will be lost';
const FOR_GOOD = 'This can’t be undone.';
const NOT_APPLIED = 'words you haven’t applied';

/** The button moves in a `setTimeout` without a delay (undo-offer.js), and `settled` waits for no timer. This one is
 * set after the editor's and is as long. Both are Node's own, which fire in the order they were set, so the editor's
 * has always come first. */
const moved = () => pause(1);

/** A page with one edit saved, and then reset. @param {any} t */
async function afterReset(t) {
  const p = await ownPage(t);
  await p.write('h1', ' mine');
  await p.s.settle();
  await p.reset();
  await p.s.settle();
  deepEqual(p.words(), ['Draft', 'Another paragraph']);
  return p;
}

for (const how of /** @type {const} */ (['before', 'after', 'cut', 'proxy'])) {
  const landed = how === 'after' || how === 'cut';
  test(`a Reset with no answer (${how}): it isn’t clear, leaving asks, and Retry save keeps the page`, async (t) => {
    const p = await ownPage(t);
    await p.write('h1', ' mine');
    await p.s.settle();
    await p.reset();
    await p.s.answer(how);
    deepEqual(p.stored(), [landed ? 'Draft' : 'Draft mine', 'Another paragraph']);
    deepEqual(p.words(), ['Draft mine', 'Another paragraph'], 'the words are still on the page');
    equal(p.line(), `${RESET_UNCLEAR} [Retry save]`);
    equal(p.asks(), true);
    await p.press(p.byId('retry-save'));
    await p.s.settle();
    deepEqual(p.stored(), ['Draft mine', 'Another paragraph']);
    deepEqual([p.asks(), p.line()], [false, 'Saved.']);
  });

  test(`a Reset with no answer (${how}), pressed again: it is reset, and Undo reset has the page`, async (t) => {
    const p = await ownPage(t);
    await p.write('h1', ' mine');
    await p.s.settle();
    await p.reset();
    await p.s.answer(how);
    await p.reset();
    await p.s.settle();
    deepEqual([p.words()[0], p.stored()[0], p.asks()], ['Draft', 'Draft', false]);
    await p.press(p.undoButton());
    await p.s.settle();
    deepEqual([p.words()[0], p.stored()[0], p.asks()], ['Draft mine', 'Draft mine', false]);
  });

  test(`an Undo reset with no answer (${how}): it isn’t clear, leaving asks, and pressed again it is done`,
    async (t) => {
      const p = await afterReset(t);
      await p.press(p.undoButton());
      await p.s.answer(how);
      equal(p.line(), `${UNDO_UNCLEAR} [Undo reset]`);
      equal(p.asks(), true);
      await p.press(p.undoButton());
      equal(p.question(), '', 'nothing has been written since');
      await p.s.settle();
      deepEqual([p.words(), p.stored()], [['Draft mine', 'Another paragraph'], ['Draft mine', 'Another paragraph']]);
      equal(p.asks(), false);
      ok(p.line().startsWith('Reset undone'), p.line());
    });
}

for (const how of /** @type {const} */ (['no', 'before'])) {
  test(`a Reset with no answer, pressed again while the page can’t be read (${how}): it is still not clear`, async (t) => {
    const p = await ownPage(t);
    await p.write('h1', ' mine');
    await p.s.settle();
    await p.reset();
    await p.s.answer('after');
    await p.reset();
    await p.s.answer(how);
    equal(p.line(), `${RESET_UNCLEAR} [Retry save]`);
    equal(p.asks(), true);
    await p.press(p.byId('retry-save'));
    await p.s.settle();
    deepEqual([p.stored()[0], p.asks()], ['Draft mine', false]);
  });
}

test('a Reset with no answer, and then somebody else’s page: Load asks, and Copy is offered', async (t) => {
  const p = await ownPage(t);
  await p.write('h1', ' mine');
  await p.s.settle();
  await p.reset();
  await p.s.answer('after');
  p.s.theirs('Theirs');
  await p.press(p.byId('retry-save'));
  await p.s.settle();
  deepEqual([p.words()[0], p.stored()[0], p.asks()], ['Draft mine', 'Theirs', true]);
  equal(p.byId('copy-edit').hidden, false);
  await p.press(p.byId('load-newer'));
  ok(p.question().startsWith('Your unsaved edit will be lost.'), p.question());
});

test('a Reset the server refuses with a reason still says that the page is unchanged', async (t) => {
  const p = await ownPage(t);
  await p.write('h1', ' mine');
  await p.s.settle();
  await p.reset();
  await p.s.answer('no');
  equal(p.line(), 'Could not reset the page. The page is unchanged. The disk is full.');
  equal(p.asks(), false);
});

test('Undo reset is kept after an edit that is saved: in More, and it asks before it takes the edit', async (t) => {
  const p = await afterReset(t);
  equal(p.undoButton().id, 'undo-reset');
  await p.write('p1', ' NEW');
  equal(p.line(), 'Saving…', 'the button isn’t in its way');
  await p.s.settle();
  equal(p.undoButton().id, 'undo-reset-more');
  ok(p.undoButton().closest('#more'));
  await p.press(p.undoButton());
  equal(p.question(), `${SINCE}. ${FOR_GOOD}`);
  await p.say('');
  await p.s.settle();
  deepEqual(p.words(), ['Draft', 'Another paragraph NEW'], 'Cancel changes nothing');
  await p.press(p.undoButton());
  await p.say('undo');
  await p.s.settle();
  deepEqual([p.words(), p.stored()], [['Draft mine', 'Another paragraph'], ['Draft mine', 'Another paragraph']]);
  equal(p.undoButton(), undefined, 'one each');
});

test('Undo reset asks before it takes an edit that isn’t saved', async (t) => {
  const p = await afterReset(t);
  await p.write('p1', ' NEW');
  await p.s.answer('no');
  equal(p.line(), 'Draft not saved. Your edits are still here. The disk is full. The page also tries again by itself. '
    + '[Retry save]');
  await p.press(p.undoButton());
  equal(p.question(), `${SINCE}. ${FOR_GOOD}`);
  await p.say('');
  deepEqual(p.words(), ['Draft', 'Another paragraph NEW']);
});

test('Undo reset doesn’t ask when what was written since is undone', async (t) => {
  const p = await afterReset(t);
  await p.write('p1', ' NEW');
  await p.s.settle();
  p.editor.undo();
  await p.s.settle();
  await p.press(p.undoButton());
  equal(p.question(), '');
  await p.s.settle();
  deepEqual(p.words(), ['Draft mine', 'Another paragraph']);
});

test('Undo reset asks for the words in an open form too', async (t) => {
  const p = await afterReset(t);
  await openForm(p, 'p1', ' FORM');
  await p.press(p.undoButton());
  equal(p.question(), `${SINCE}, also in an open form or field. ${FOR_GOOD}`);
  await p.say('');
  equal(p.document.querySelector('[aria-label="Edit paragraph"] textarea')?.value, 'Another paragraph FORM');
});

test('Undo reset pressed while an edit is being saved asks at once, and is done when the save ends', async (t) => {
  for (const how of /** @type {const} */ (['', 'no'])) await t.test(how || 'saved', async (t) => {
    const p = await afterReset(t);
    await p.write('p1', ' NEW');
    equal(p.s.waiting(), 1);
    equal(await p.press(p.undoButton()), true, 'it can be pressed');
    equal(p.question(), `${SINCE}. ${FOR_GOOD}`);
    await p.say('undo');
    equal(p.line(), 'The reset is undone when the save has ended.');
    equal(p.s.waiting(), 1, 'nothing is sent beside the save');
    await p.s.answer(how);
    await p.s.settle();
    deepEqual([p.words(), p.stored()], [['Draft mine', 'Another paragraph'], ['Draft mine', 'Another paragraph']]);
    ok(p.line().startsWith('Reset undone'), p.line());
  });
});

test('words written after the yes, while the save is on its way, are asked for again', async (t) => {
  const p = await afterReset(t);
  await p.write('p1', ' NEW');
  await p.press(p.undoButton());
  await p.say('undo');
  await p.write('h1', ' LATER');
  await p.s.settle();
  equal(p.question(), `${SINCE}. ${FOR_GOOD}`);
  deepEqual(p.words(), ['Draft LATER', 'Another paragraph NEW']);
  await p.say('');
  deepEqual(p.stored(), ['Draft LATER', 'Another paragraph NEW']);
});

test('the button doesn’t move under a press', async (t) => {
  const p = await afterReset(t), undo = p.byId('undo-reset');
  p.editor.focusBlock('p1');
  await settled();
  p.field('text').focus();
  await p.type(' NEW');
  // The press takes focus out of the field, and that edit is what would move the button.
  equal(await p.press(undo), true, 'the click still lands on it');
  equal(p.question(), `${SINCE}. ${FOR_GOOD}`);
  await p.say('');
  equal(p.document.activeElement, undo.querySelector('button'), 'Cancel gives focus back to it');
  await p.s.settle();
  await moved();
  equal(p.undoButton().id, 'undo-reset', 'so it stays');
  p.document.activeElement?.blur();
  await moved();
  equal(p.undoButton().id, 'undo-reset-more');
});

test('with focus on it the button stays until focus leaves it', async (t) => {
  const p = await afterReset(t), undo = p.byId('undo-reset'), inner = undo.querySelector('button');
  inner.focus();
  p.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'From somewhere' } }, 'Edited');
  await settled();
  equal(p.document.activeElement, inner);
  equal(undo.hidden, false);
  inner.blur();
  await moved();
  equal(p.undoButton().id, 'undo-reset-more');
  await p.s.settle();
});

test('⌘Z after an edit undoes the edit, and never the reset behind it', async (t) => {
  const p = await afterReset(t);
  await p.write('p1', ' NEW');
  await p.s.settle();
  for (let i = 0; i < 2; i++) {
    p.editor.focusBlock('p1');
    await settled();
    await p.key('z', { metaKey: true });
    await p.s.settle();
  }
  deepEqual(p.words(), ['Draft', 'Another paragraph']);
  equal(p.undoButton().id, 'undo-reset-more', 'and the page from before Reset is still there');
});

test('Load says that the page from before Reset goes too, and a conflict alone doesn’t take it', async (t) => {
  const p = await afterReset(t);
  p.s.theirs('Theirs');
  await p.press(p.undoButton());
  await p.s.settle();
  await moved();
  equal(p.undoButton().id, 'undo-reset-more');
  ok(p.undoButton().hasAttribute('disabled'), 'it can’t go over the newer version');
  await p.press(p.byId('load-newer'));
  equal(p.question(), `The page from before Reset will be lost. ${FOR_GOOD}`);
  await p.say('');
  ok(p.undoButton());
  await p.press(p.byId('load-newer'));
  await p.say('load');
  await p.s.settle();
  deepEqual([p.words()[0], p.undoButton()], ['Theirs', undefined]);
});

test('Reset’s question: how long Undo reset has the page, what it can’t bring back, and the page before', async (t) => {
  const p = await afterReset(t);
  await p.write('p1', ' NEW');
  await p.s.settle();
  const question = 'Your edits will be removed. Undo reset brings them back until you reload, but not ';
  await p.reset(false);
  equal(p.question(), `${question}the page before the last Reset.`);
  await p.say('');
  await openForm(p, 'h1', ' FORM');
  await p.reset(false);
  equal(p.question(), `${question}${NOT_APPLIED} or the page before that.`);
  await p.say('');
  equal(p.document.querySelector('[aria-label="Edit paragraph"] textarea')?.value, 'Draft FORM');
});

/** Reset, and undone again: the bar's Redo offers the reset once more. @param {any} t */
async function redoOffered(t) {
  const p = await afterReset(t);
  await p.press(p.undoButton());
  await p.s.settle();
  equal(p.bar('Redo').title, 'Redo: reset');
  return p;
}

test('Redo of a Reset asks as Reset does when something is begun, and else goes on at once', async (t) => {
  const p = await redoOffered(t);
  await openForm(p, 'p1', ' FORM');
  await p.pressBar('Redo');
  equal(p.question(), 'Your edits will be removed. Undo reset brings them back until you reload, but not '
    + `${NOT_APPLIED}.`);
  equal(p.s.waiting(), 0, 'nothing is sent before the answer');
  await p.say('');
  equal(p.document.querySelector('[aria-label="Edit paragraph"] textarea')?.value, 'Another paragraph FORM');
  await p.pressBar('Redo');
  await p.say('reset');
  await p.s.settle();
  deepEqual([p.words()[0], p.byId('reset-status').textContent], ['Draft', 'Redid: reset the page.']);

  await p.press(p.undoButton());
  await p.s.settle();
  await p.pressBar('Redo');
  equal(p.question(), '', 'nothing is begun');
  await p.s.settle();
  equal(p.byId('reset-status').textContent, 'Redid: reset the page.');
});

test('Redo of a Reset asks for a field that can’t be applied too, also by key', async (t) => {
  const p = await ownPage(t);
  p.editor.apply({ op: 'insert-after', afterId: 'p1', block: { type: 'heading', id: 'h2', level: 2, heading: 'More' } },
    'Added');
  await p.s.settle();
  await p.reset();
  await p.s.settle();
  await p.press(p.undoButton());
  await p.s.settle();
  p.editor.focusBlock('h2');
  await settled();
  p.field('anchor').focus();
  await p.type('not a target!');
  p.field('anchor').blur();
  await settled();
  p.document.body.dispatchEvent(new p.document.defaultView.KeyboardEvent('keydown',
    { key: 'z', metaKey: true, shiftKey: true, bubbles: true, cancelable: true }));
  await settled();
  ok(p.question().includes(NOT_APPLIED), p.question());
  await p.say('');
  equal(p.field('anchor').value, 'not a target!');
});

for (const how of /** @type {const} */ (['before', 'no'])) {
  test(`Undo reset that was never sent, as the page couldn’t be read first (${how}), says that it wasn’t undone`,
    async (t) => {
      const p = await afterReset(t);
      await p.write('p1', ' NEW');
      await p.s.settle();
      await p.reset();
      await p.s.answer('after');
      equal(p.line(), `${RESET_UNCLEAR} [Retry save]`);
      await p.press(p.undoButton());
      await p.say('undo');
      await p.s.answer(how);
      deepEqual(p.s.asked.slice(-1), ['GET /api/draft'], 'no undo was sent');
      equal(p.byId('draft-error').textContent, 'The reset wasn’t undone. There was no answer. Press Undo reset again.');
      equal(p.asks(), true);
      await p.press(p.undoButton());
      if (p.question()) await p.say('undo');
      await p.s.settle();
      deepEqual([p.words(), p.stored(), p.asks()],
        [['Draft mine', 'Another paragraph'], ['Draft mine', 'Another paragraph'], false]);
    });
}

test('it says what is on its way, and nothing of it afterwards', async (t) => {
  const p = await ownPage(t);
  await p.write('h1', ' mine');
  await p.s.settle();
  await p.reset();
  equal(p.line(), 'Resetting…');
  await p.s.settle();
  await p.press(p.undoButton());
  ok(p.line().startsWith('Undoing the reset…'), p.line());
  await p.s.settle();
  equal(p.byId('draft-error').textContent, '');
  p.s.theirs('Theirs');
  await p.write('p1', ' x');
  await p.s.settle();
  await p.press(p.byId('load-newer'));
  await p.say('load');
  equal(p.byId('draft-error').textContent, 'Loading…');
  await p.s.settle();
  deepEqual([p.words()[0], p.line()], ['Theirs', '']);
});

for (const what of /** @type {const} */ (['Reset', 'Undo reset', 'Load'])) {
  test(`${what}: a server that never answers lets the page go after a while, and it isn’t clear`, async (t) => {
    const p = what === 'Undo reset' ? await afterReset(t) : await ownPage(t);
    if (what !== 'Undo reset') { await p.write('h1', ' mine'); await p.s.settle(); }
    if (what === 'Load') { p.s.theirs('Theirs'); await p.write('p1', ' x'); await p.s.settle(); }
    t.mock.timers.enable({ apis: ['setTimeout'] });
    if (what === 'Reset') await p.reset();
    else await p.press(what === 'Load' ? p.byId('load-newer') : p.undoButton());
    if (what === 'Load') await p.say('load');
    equal(p.editor.getAttribute('draft-saving'), 'load');
    t.mock.timers.tick(LIMIT - 1);
    await settled();
    equal(p.editor.getAttribute('draft-saving'), 'load', 'it has its time');
    t.mock.timers.tick(1);
    await settled();
    equal(p.editor.hasAttribute('draft-saving'), false);
    equal(p.asks(), true);
    const said = p.byId('draft-error').textContent;
    if (what === 'Load') ok(said.startsWith('Could not load the newer version. The page is unchanged.'), said);
    else equal(said, what === 'Reset' ? RESET_UNCLEAR : UNDO_UNCLEAR);
    t.mock.timers.reset();
    // The answer that comes in the end changes nothing.
    const words = p.words();
    await p.s.settle();
    deepEqual([p.words(), p.byId('draft-error').textContent], [words, said]);
  });
}

for (const how of /** @type {const} */ (['after', 'before'])) {
  test(`Undo reset that waited for a save without an answer (${how}) is done, and nobody else is blamed`, async (t) => {
    const p = await afterReset(t);
    await p.write('p1', ' NEW');
    await p.press(p.undoButton());
    await p.say('undo');
    await p.s.answer(how);
    await p.s.settle();
    deepEqual([p.words(), p.stored(), p.asks()],
      [['Draft mine', 'Another paragraph'], ['Draft mine', 'Another paragraph'], false]);
    ok(p.line().startsWith('Reset undone'), p.line());
  });
}

test('somebody else’s version after a save without an answer is still theirs', async (t) => {
  const p = await afterReset(t);
  await p.write('p1', ' NEW');
  await p.s.answer('before');
  p.s.theirs('Theirs');
  await p.press(p.undoButton());
  await p.say('undo');
  await p.s.settle();
  deepEqual([p.stored()[0], p.editor.getAttribute('draft-unsaved')], ['Theirs', 'conflict']);
  ok(p.undoButton(), 'and the page from before Reset is kept');
});

test('what Reset says says until when Undo reset has the page', async (t) => {
  const p = await afterReset(t);
  equal(p.byId('reset-status').textContent, 'The page is back to how it started. Undo reset brings your '
    + 'edits back until you reload.');
});

/** @param {Awaited<ReturnType<typeof ownPage>>} p @param {string} id @param {string} words */
async function openForm(p, id, words) {
  p.editor.focusBlock(id);
  await settled();
  /** @type {any} */ (p.document.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]')).click();
  await settled();
  equal(p.at().getAttribute('aria-label'), 'Paragraph text');
  await p.type(words);
}

for (const what of /** @type {const} */ (['Load', 'Reset', 'Undo reset'])) {
  /** Sends it with nothing unsaved. @param {any} t @param {(p: any) => Promise<void>} [first] */
  const sent = async (t, first = async () => {}) => {
    const p = what === 'Undo reset' ? await afterReset(t) : await ownPage(t);
    if (what !== 'Undo reset') { await p.write('h1', ' mine'); await p.s.settle(); }
    if (what === 'Load') {
      p.s.theirs('Theirs');
      await p.write('p1', ' x');
      await p.s.settle();
      p.editor.undo();
      await settled();
    }
    p.editor.focusBlock('p1');
    await settled();
    await first(p);
    if (what === 'Load') await p.press(p.byId('load-newer'));
    else if (what === 'Reset') await p.reset();
    else await p.press(p.undoButton());
    equal(p.question(), '');
    equal(p.s.waiting(), 1, `${what} is on its way`);
    return p;
  };

  test(`${what}: nothing can be typed beside the canvas while the page is being replaced`, async (t) => {
    const p = await sent(t);
    p.field('text').focus();
    await p.type(' WORDS');
    equal(p.field('text').value, 'Another paragraph');
    await p.s.answer('no');
    p.field('text').focus();
    await p.type('!');
    equal(p.field('text').value, 'Another paragraph!', 'it failed, so the field is open again');
  });

  test(`${what}: nor in an “Edit paragraph” form that is open`, async (t) => {
    const p = await sent(t, async (p) => { await openForm(p, 'p1', ''); });
    const box = () => p.document.querySelector('[aria-label="Edit paragraph"] textarea');
    box().focus();
    await p.type(' WORDS');
    equal(box().value, 'Another paragraph');
    await p.s.answer('no');
    box().focus();
    await p.type('!');
    equal(box().value, 'Another paragraph!');
  });
}

test('words that couldn’t be applied are still in their field after a Reset that failed', async (t) => {
  const p = await ownPage(t);
  await p.write('h1', ' mine');
  await p.s.settle();
  await openForm(p, 'p1', ' FORM');
  await p.reset();
  await p.s.answer('no');
  equal(p.document.querySelector('[aria-label="Edit paragraph"] textarea')?.value, 'Another paragraph FORM');
  equal(p.asks(), true);
});

test('an ordinary save locks nothing: words in a field beside the canvas are taken meanwhile', async (t) => {
  const p = await ownPage(t);
  await p.write('h1', ' mine');
  equal(p.s.waiting(), 1);
  p.editor.focusBlock('p1');
  await settled();
  p.field('text').focus();
  await p.type(' WORDS');
  p.field('text').blur();
  await settled();
  await p.s.settle();
  deepEqual(p.stored(), ['Draft mine', 'Another paragraph WORDS']);
});

for (const [name, says] of [['QuotaExceededError', 'the browser has no room left for it.'],
  ['SecurityError', 'the browser doesn\'t let this page store it.']]) {
  test(`${name}: the note says nothing of the save, and “Saving…” is seen under it`, async (t) => {
    const p = await ownPage(t);
    t.mock.method(Object.getPrototypeOf(p.document.defaultView.sessionStorage), 'setItem',
      () => { throw Object.assign(new Error('no'), { name }); });
    await p.write('h1', ' one');
    await p.s.settle();
    const note = `Undo can't be kept after a reload: ${says}`;
    equal(p.line(), note);
    await p.write('p1', ' two');
    equal(p.line(), 'Saving…');
    await p.s.settle();
    equal(p.line(), note, 'and it comes back');
  });
}

test('the note about storage is read once, however many saves follow, also as “Saving…” covers it', async (t) => {
  const p = await ownPage(t), win = p.document.defaultView;
  // As in a browser, where the line is measured and its words are written anew each time it is shown.
  const { prototype } = win.HTMLElement, own = Object.getOwnPropertyDescriptor(prototype, 'offsetHeight');
  Object.defineProperty(prototype, 'offsetHeight', { configurable: true, get: () => 20 });
  t.after(() => { Object.defineProperty(prototype, 'offsetHeight', own); });
  t.mock.method(Object.getPrototypeOf(win.sessionStorage), 'setItem',
    () => { throw Object.assign(new Error('no'), { name: 'QuotaExceededError' }); });
  /** @type {string[]} */ const read = [];
  let written = 0;
  new win.MutationObserver((records) => records.forEach(({ addedNodes }) =>
    addedNodes.forEach(({ textContent }) => read.push(textContent)))).observe(
    p.document.querySelector('[data-slot=agility-said-aloud]'), { childList: true });
  new win.MutationObserver(() => { written += 1; }).observe(p.byId('reset-status'), { childList: true });
  for (const words of [' one', ' two', ' three']) {
    await p.write('h1', words);
    await pause(80);
    await p.s.settle();
    await pause(80);
  }
  equal(p.line(), "Undo can't be kept after a reload: the browser has no room left for it.");
  deepEqual(read.filter((words) => words.startsWith('Undo can')), [p.line()]);
  ok(written > 1, `it is drawn again each time it is shown: ${written}`);
});

test('“Saved.” goes when a field, a form or a text gets new words', async (t) => {
  for (const where of ['field', 'form', 'text']) await t.test(where, async (t) => {
    const p = await ownPage(t);
    await p.write('h1', ' mine');
    await p.s.answer('no');
    await p.press(p.byId('retry-save'));
    await p.s.settle();
    equal(p.line(), 'Saved.');
    if (where === 'form') await openForm(p, 'p1', ' x');
    else if (where === 'text') await p.write('p1', ' x', '');
    else {
      p.editor.focusBlock('p1');
      await settled();
      p.field('text').focus();
      await p.type(' x');
    }
    // A text on the canvas has its own hint there instead.
    deepEqual([p.asks(), p.byId('draft-error').textContent], [true, '']);
  });
});
