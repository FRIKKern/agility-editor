// A press on a button in the row at the top that is off, on Agility's own page: it says why, once, in the bar's place
// for words, and does nothing else. Without a browser, so BarkUI's own part of the press isn't here: that a real press
// by mouse, touch and key arrives is pressed in Chrome (scripts/dev-check-why.test.mjs, dev-bar-undo-reach.test.mjs).
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { own, view } from '../test-support/held-saves.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';
import { mountCheckSkip } from '../src/chrome/check-skip.js';
import { HOLDS_CHANGES } from '../src/chrome/standalone-save-state.js';

const WAIT = 'Wait for the save to finish.', LOAD = 'Wait for the page to load.';
const SAVED = 'The page is saved. Press Check page again.', LOCKED = 'This page can’t be edited now.';

/** @param {any} t */
async function open(t) {
  const p = await ownPage(t, undefined, {}, { sheet: true, header: true });
  const check = p.byId('check'), button = check.querySelector('button');
  const why = /** @type {any} */ (p.document.querySelector('[data-slot=agility-publish-why]'));
  /** @type {string[]} */ const read = [];
  const aloud = /** @type {any} */ (p.document.querySelector('[data-slot=agility-said-aloud]'));
  const watch = new view.MutationObserver((/** @type {any[]} */ list) => {
    for (const { addedNodes } of list) for (const node of addedNodes) read.push(node.textContent);
  });
  watch.observe(aloud, { childList: true });
  t.after(() => watch.disconnect());
  return { ...p, pressOn: p.press, check, button, why, off: () => check.hasAttribute('disabled'),
    /** How often `words` have been read out. */
    async times(/** @type {string} */ words) {
      await sleep(80);
      return read.filter((one) => one === words).length;
    },
    /** What the line says, and which button has the focus. */
    now: () => [why.textContent, p.at().closest('ui-button')?.id ?? ''],
    async press(/** @type {any} */ node = button, detail = 1) {
      node.dispatchEvent(new view.MouseEvent('click', { bubbles: true, cancelable: true, detail }));
      await settled();
    },
    checks: () => p.s.asked.filter((one) => one.includes('/api/proof')).length };
}

test('Check page takes a press also while it is off', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  ok(/<ui-button id="check"[^>]* focusable-when-disabled[ >]/.test(page), 'else the browser gives it no press');
});

test('Check page during a save says what it waits for, and then to press it again', async (t) => {
  const p = await open(t);
  await p.write('p1', ' more');
  ok(p.off() && p.s.waiting() === 1, 'the save waits for its answer');
  await p.press();
  await p.press(p.button, 2);
  deepEqual(p.now(), [WAIT, 'check']);
  equal(await p.times(WAIT), 1, 'read out once, also for a double click');
  await p.s.settle();
  equal(p.off(), false);
  deepEqual(p.now(), [SAVED, 'check']);
  deepEqual([await p.times(SAVED), p.checks()], [1, 0], 'and no check has begun');
  p.check.dispatchEvent(new view.CustomEvent('action', { detail: { waitUntil() {} } }));
  equal(p.why.textContent, '', 'it is over when the check begins');
});

test('the next save ends what was said after the one before', async (t) => {
  const p = await open(t);
  await p.write('p1', ' more');
  await p.press();
  await p.s.settle();
  equal(p.why.textContent, SAVED);
  p.editor.undo();
  await settled();
  ok(p.off());
  equal(p.why.textContent, '');
  await p.s.settle();
  equal(p.why.textContent, '', 'nobody pressed for that one');
});

test('an author who has gone on hears no more of the press', async (t) => {
  const p = await open(t);
  await p.write('p1', ' more');
  await p.press();
  equal(p.why.textContent, WAIT);
  p.editor.focusBlock('h1');
  await p.s.settle();
  deepEqual([p.off(), p.why.textContent, await p.times(SAVED)], [false, '', 0]);
});

test('it never says that the page is saved while something on it is not', async (t) => {
  const p = await open(t);
  await p.write('p1', ' more');
  await p.press();
  p.editor[HOLDS_CHANGES] = () => true;
  await p.s.settle();
  deepEqual(p.now(), ['Press Check page again.', 'check']);
});

/** A page whose Undo reset got no answer. `publish`: what Publish request waits for. @param {any} t */
async function lostUndo(t) {
  const p = await open(t);
  await p.write('p1', ' more');
  await p.s.settle();
  await p.reset();
  await p.s.settle();
  await p.pressOn(p.undoButton());
  await p.s.answer('before');
  const slot = /** @type {any} */ (p.document.querySelector('[data-slot=agility-publish] [data-slot=button]'));
  return { ...p, slot, unsaved: () => p.editor.getAttribute('draft-unsaved'), publish: () => slot.title };
}

test('where Undo reset is the way on, Check page and Publish request both lead there', async (t) => {
  const p = await lostUndo(t);
  ok(/Press Undo reset again/.test(p.line()), p.line());
  deepEqual([p.unsaved(), p.publish(), p.byId('retry-save').hidden], ['reset', 'Press Undo reset first', true]);
  await p.press();
  equal(p.now()[1], 'undo-reset');
  equal(await p.times('Press Undo reset first.'), 1);
  p.at().blur();
  await p.press(p.slot);
  equal(p.now()[1], 'undo-reset');
  equal(await p.times('Press Undo reset first.'), 2);
  await p.pressOn(p.undoButton());
  await p.s.settle();
  equal(p.unsaved(), null, 'done');
  ok(!/Undo reset|Retry/.test(p.publish()), p.publish());
});

test('what is offered next takes its place: Retry save, then Load, then nothing', async (t) => {
  const p = await lostUndo(t);
  await p.write('p1', ' new');
  await p.s.answer('no');
  deepEqual([p.unsaved(), p.publish(), p.byId('retry-save').hidden], ['', 'Retry save first', false]);
  p.s.theirs('Theirs');
  await p.pressOn(p.byId('retry-save'));
  await p.s.settle();
  deepEqual([p.unsaved(), p.publish()], ['conflict', 'Load the newer version first']);
  await p.pressOn(p.byId('load-newer'));
  await p.say('load');
  await p.s.settle();
  equal(p.unsaved(), null);
});

test('an Undo reset that meets somebody else’s version leads to Load, and no longer to Undo reset', async (t) => {
  const p = await lostUndo(t);
  p.s.theirs('Theirs');
  await p.pressOn(p.undoButton());
  await p.s.settle();
  deepEqual([p.unsaved(), p.publish()], ['conflict', 'Load the newer version first']);
});

test('after a save that failed the error stands, and the focus goes to Retry save', async (t) => {
  const p = await open(t);
  await p.write('p1', ' more');
  await p.press();
  await p.s.answer('no');
  deepEqual([p.off(), p.why.textContent], [true, ''], 'the error is the answer');
  ok(/not saved/.test(p.line()), p.line());
  await p.press();
  equal(p.now()[1], 'retry-save');
  ok(/not saved/.test(p.line()), p.line());
  deepEqual([await p.times('Retry save first.'), await p.times(SAVED), p.checks()], [1, 0, 0]);
});

test('when the page has changed somewhere else, it leads to Load', async (t) => {
  const p = await open(t);
  p.s.theirs('Theirs');
  await p.write('p1', ' more');
  await p.s.settle();
  equal(p.editor.getAttribute('draft-unsaved'), 'conflict');
  await p.press();
  equal(p.now()[1], 'load-newer');
  equal(await p.times('Load the newer version first.'), 1);
});

test('while the page is replaced all three wait for it, and nothing is said of a save', async (t) => {
  const p = await open(t);
  await p.write('p1', ' more');
  await p.s.settle();
  await p.reset();
  equal(p.editor.getAttribute('draft-saving'), 'load');
  await p.press();
  equal(p.why.textContent, LOAD);
  await p.press(p.bar('Undo'));
  equal(p.why.textContent, LOAD);
  await p.press();
  await p.s.settle();
  deepEqual([p.off(), p.why.textContent, await p.times(SAVED)], [false, '', 0]);
});

test('off without a save or an error to wait for, it says nothing: a page that never loaded has said so', async (t) => {
  const p = await open(t);
  p.check.setAttribute('disabled', '');
  await p.press();
  equal(p.why.textContent, '');
  p.check.removeAttribute('disabled');
  // While a check runs, BarkUI marks the button alone, and a save may be on its way by then.
  p.button.setAttribute('aria-disabled', 'true');
  await p.press();
  equal(p.why.textContent, '');
});

test('a page that is stored elsewhere has no check, so Check page says nothing of one', async (t) => {
  const p = await open(t);
  equal(p.check.hasAttribute('data-no-check'), false, 'and not of Agility’s own');
  p.check.setAttribute('data-no-check', '');
  await p.write('p1', ' more');
  await p.press();
  equal(p.why.textContent, '');
});

test('Enter held down is one press: it neither says it again nor presses Retry save', async (t) => {
  const p = await open(t);
  const enter = (/** @type {boolean} */ repeat) => p.at().dispatchEvent(new view.KeyboardEvent('keydown',
    { key: 'Enter', bubbles: true, cancelable: true, repeat }));
  await p.write('p1', ' more');
  p.button.focus();
  equal(enter(false), true);
  await p.press();
  equal(enter(true), false, 'on Check page');
  await p.s.answer('no');
  equal(enter(false), true);
  await p.press();
  equal(p.now()[1], 'retry-save');
  equal(enter(true), false, 'on Retry save');
  equal(enter(false), true, 'a press of its own is taken');
});

/** The page with “Go to Check page”, as Tab from the canvas finds it. BarkUI presses it by `click`. @param {any} t */
async function withSkip(t) {
  const p = await open(t);
  const { slot } = /** @type {any} */ (mountCheckSkip(p.document, p.document.querySelector('.inspector')));
  slot.tabIndex = 0;
  let actions = 0;
  p.check.addEventListener('action', () => { actions += 1; });
  /** How often Check page itself was pressed. */ let presses = 0;
  p.button.addEventListener('click', () => { presses += 1; });
  return { ...p, slot, counts: () => [presses, actions, p.checks()],
    async go() { slot.focus(); await p.press(slot, 0); } };
}

test('“Go to Check page” during a save says what Check page waits for, and begins no check', async (t) => {
  const p = await withSkip(t);
  await p.write('p1', ' more');
  ok(p.off() && p.slot.hasAttribute('data-disabled'));
  await p.go();
  deepEqual([p.now(), await p.times(WAIT), p.counts()], [[WAIT, 'check'], 1, [1, 0, 0]]);
  // Enter that is still held down is on Check page by now.
  const held = new view.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, repeat: true });
  equal(p.at().dispatchEvent(held), false, 'and is no press of its own');
  await p.s.settle();
  deepEqual([p.now(), await p.times(SAVED), p.counts()], [[SAVED, 'check'], 1, [1, 0, 0]]);
});

test('“Go to Check page” after a save that failed leads to Retry save', async (t) => {
  const p = await withSkip(t);
  await p.write('p1', ' more');
  await p.s.answer('no');
  await p.go();
  deepEqual([p.now()[1], await p.times('Retry save first.'), p.counts()], ['retry-save', 1, [1, 0, 0]]);
});

test('“Go to Check page” while Check page is on only goes there', async (t) => {
  const p = await withSkip(t);
  equal(p.off(), false);
  await p.go();
  deepEqual([p.now(), p.counts()], [['', 'check'], [0, 0, 0]]);
  // A browser makes a press of each Enter on a button, unless the key is stopped.
  const enter = (/** @type {boolean} */ repeat) => p.at().dispatchEvent(new view.KeyboardEvent('keydown',
    { key: 'Enter', bubbles: true, cancelable: true, repeat }));
  equal(enter(true), false, 'Enter still held down begins no check');
  equal(enter(false), true, 'a press of its own is taken');
});

test('Undo and Redo on a locked page say that it is locked, and not what was undone', async (t) => {
  const p = await open(t);
  for (const words of [' one', ' two']) {
    await p.write('p1', words);
    await p.s.settle();
  }
  await p.pressBar('Undo');
  await p.s.settle();
  const was = p.words(), note = p.line();
  ok(note.startsWith('Undid: '), note);
  p.editor.readOnly = true;
  await settled();
  equal(p.line(), note, 'nothing is said before a press');
  const sent = p.s.asked.length;
  for (const side of /** @type {const} */ (['Undo', 'Redo'])) {
    await p.press(p.bar(side));
    deepEqual([p.line(), p.words(), p.s.asked.length], [LOCKED, was, sent], side);
    await sleep(80);
  }
  equal(await p.times(LOCKED), 2, 'once for each press');
  p.editor.readOnly = false;
  await settled();
  equal(p.why.textContent, '', 'it goes with the lock');
});

test('with nothing to undo, and no lock, Undo says nothing', async (t) => {
  const p = await open(t);
  ok(p.bar('Undo').hasAttribute('data-disabled'));
  await p.press(p.bar('Undo'));
  equal(p.why.textContent, '');
});

test('the shell marks a page that is stored elsewhere', async (t) => {
  await own(t, [{ id: 'check-skip', mount({ doc, inspector }) { mountCheckSkip(doc, inspector); } }]);
  ok(view.document.getElementById('check')?.hasAttribute('data-no-check'));
  equal(view.document.getElementById('check-skip'), null, 'and offers no way to a check it doesn’t have');
});
