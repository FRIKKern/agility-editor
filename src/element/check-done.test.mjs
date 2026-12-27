// Check page's answer never moves the page or the focus, whatever it is and whatever the author does meanwhile. The bar
// says it once, and Show result goes there. Over the real editor and Proof (test-support/whole-page.mjs).
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { wholePage } from '../../test-support/whole-page.mjs';
import { mountCheckDone } from './check-done.js';

const DIFFS = [390, 768, 1024, 1280, 1440].map((width) => ({ frame: 'wide', width, changed_px: 0 }));

/** @param {import('node:test').TestContext} t @param {number} [at] where the result stands in the window */
function open(t, at = 3000) {
  const i = wholePage(t), { doc, editor, check, proof } = i, win = /** @type {any} */ (doc.defaultView);
  /** @type {string[]} */ const moves = [], read = [];
  const proto = win.Element.prototype, own = { into: proto.scrollIntoView, by: win.scrollBy, to: win.scrollTo };
  proto.scrollIntoView = function into() { moves.push(this.id || this.localName); };
  win.scrollBy = win.scrollTo = () => { moves.push('page'); };
  /** @type {(seen: { isIntersecting: boolean }[]) => void} */ let seen = () => {};
  win.IntersectionObserver = class {
    constructor(/** @type {typeof seen} */ run) { seen = run; }
    observe() {}
  };
  t.after(() => {
    Object.assign(proto, { scrollIntoView: own.into });
    Object.assign(win, { scrollBy: own.by, scrollTo: own.to });
  });
  const state = /** @type {HTMLElement} */ (doc.getElementById('proof-state'));
  state.getBoundingClientRect = () => /** @type {any} */ ({ top: at, bottom: at + 20 });
  const status = /** @type {HTMLElement} */ (doc.getElementById('proof-status'));
  mountCheckDone(doc, editor);
  // What a screen reader is given: the bar's words, and the result's own unless its region is quiet.
  new win.MutationObserver((/** @type {MutationRecord[]} */ changes) => {
    for (const { target, addedNodes } of changes) {
      const slot = /** @type {HTMLElement} */ (target).dataset?.slot;
      if (slot === 'agility-said-aloud') for (const node of addedNodes) read.push(`bar: ${node.textContent}`);
      if (status.contains(target) && status.getAttribute('aria-live') !== 'off') read.push('result');
    }
  }).observe(doc.body, { subtree: true, childList: true, characterData: true });
  const button = /** @type {HTMLElement} */ (check.querySelector('button'));
  const saved = /** @type {any} */ ({ section: editor.section, fields: [], rev: '1' });
  const answers = {
    pass: () => proof.showBundle(saved, /** @type {any} */ ({ bundle: { status: 'pass', laws: [], diffs: DIFFS } })),
    finds: () => proof.showBundle(saved, /** @type {any} */ ({ bundle: { status: 'fail', diffs: DIFFS,
      laws: [{ id: 'skipped-heading-level', status: 'fail', measured: 1 }] },
    findings: [{ law: 'skipped-heading-level', blockId: 'h1', level: 3, previous: 1 }] })),
    'a check that fails': () => proof.showProof('Couldn’t check', 'This version wasn’t checked. Try again.'),
  };
  return { ...i, win, moves, read, button, status, answers,
    action: () => check.dispatchEvent(new win.CustomEvent('action', { cancelable: true, detail: {} })),
    look: () => seen([{ isIntersecting: true }]),
    async answer(/** @type {() => void} */ write) {
      proof.showResult(write);
      await sleep(80);
    } };
}

/** What the author does before the answer comes. @type {Record<string, (i: ReturnType<typeof open>) => void>} */
const AUTHOR = {
  'who only waits': ({ button }) => button.focus(),
  'with a block chosen': ({ editor, button }) => {
    editor.focusBlock('img');
    button.focus();
  },
  'with a text open': ({ doc, editor, win }) => {
    editor.focusBlock('p1');
    doc.querySelector('[data-block-id=p1]')?.dispatchEvent(new win.MouseEvent('dblclick', { bubbles: true }));
    const text = /** @type {HTMLTextAreaElement} */ (doc.querySelector('[data-slot=agility-text]'));
    text.focus();
    text.setSelectionRange(3, 3);
  },
};
const SAYS = { pass: /^Check page is done: (?!Blocked).+/, finds: /^Check page is done: 1 thing to fix\./,
  'a check that fails': /^Check page couldn’t finish\./ };

for (const [who, does] of Object.entries(AUTHOR)) for (const what of /** @type {const} */ (['pass', 'finds',
  'a check that fails'])) {
  test(`${what}, for an author ${who}: nothing moves, and it is said once`, async (t) => {
    const i = open(t), { doc, editor } = i;
    does(i);
    const caret = () => /** @type {HTMLTextAreaElement} */ (doc.activeElement).selectionStart;
    const was = [doc.activeElement, caret(), JSON.stringify(editor.selected)];
    i.action();
    i.proof.showProof('Checking', 'Checking Web at 5 widths…');
    await sleep(80);
    i.moves.length = i.read.length = 0;
    await i.answer(i.answers[what]);
    deepEqual([doc.activeElement, caret(), JSON.stringify(editor.selected)], was);
    deepEqual(i.moves, []);
    equal(i.read.length, 1, i.read.join(' | '));
    match(i.read[0].replace('bar: ', ''), SAYS[what]);
    let checks = 0;
    i.check.addEventListener('action', () => { checks++; });
    if (what === 'a check that fails') {
      equal(i.button.textContent, 'Check page', 'there is nothing to show');
      i.action();
      deepEqual([checks, doc.activeElement, i.moves], [1, was[0], []], 'one press tries again');
      i.proof.showProof('Checking', 'Checking Web at 5 widths…');
      await sleep(5);
      equal(doc.querySelector('[data-slot=agility-check-done]')?.textContent, '', 'and what was said is over');
      return;
    }
    equal(i.button.textContent, 'Show result');

    // Now the author wants to see it.
    i.action();
    equal(checks, 0, 'no new check');
    equal(doc.activeElement, i.status);
    deepEqual(i.moves, ['proof-status']);
    equal(i.button.textContent, 'Check page');
    await sleep(80);
    equal(i.read.length, 1, 'the focus reads the result, and nothing says it again');
    i.status.dispatchEvent(new i.win.FocusEvent('focusout', { bubbles: true }));
    equal(i.status.getAttribute('aria-live'), null, 'once the focus leaves, the result is spoken again');
  });
}

test('a result that stands in the window is read there, once, and nothing is offered', async (t) => {
  const i = open(t, 300);
  i.button.focus();
  await i.answer(i.answers.pass);
  deepEqual([i.doc.activeElement, i.moves, i.button.textContent], [i.button, [], 'Check page']);
  equal(i.read.filter((one) => one.startsWith('bar')).length, 0);
  equal(i.status.getAttribute('aria-live'), null);
});

test('a result behind the row at the window’s top can’t be read there, so it is said and offered', async (t) => {
  const i = open(t, 20), { win, doc } = i, style = win.getComputedStyle;
  t.after(() => { win.getComputedStyle = style; });
  win.getComputedStyle = (/** @type {Element} */ node, /** @type {any[]} */ ...more) => node === doc.documentElement
    ? new Proxy(style.call(win, node), { get: (own, name) => name === 'scrollPaddingTop' ? '57px'
      : Reflect.get(own, name) }) : style.call(win, node, ...more);
  await i.answer(i.answers.pass);
  equal(i.button.textContent, 'Show result');
  equal(i.read.filter((one) => one.startsWith('bar')).length, 1);
});

test('Proof is never lower from the press to the next edit, so the page keeps its length', (t) => {
  const { proof, status } = open(t), panel = /** @type {HTMLElement} */ (status.closest('.panel'));
  Object.defineProperty(panel, 'offsetHeight', { configurable: true, value: 210 });
  proof.showProof('Checking', 'Checking Web at 5 widths…');
  equal(panel.style.minBlockSize, '210px');
  proof.showResult(() => proof.showProof('Couldn’t check', 'Try again.'));
  equal(panel.style.minBlockSize, '210px');
  proof.showProof('Not checked yet', '');
  equal(panel.style.minBlockSize, '');
});

test('the author scrolls to the result: Show result has done its work, and is Check page again', async (t) => {
  const i = open(t);
  await i.answer(i.answers.finds);
  equal(i.button.textContent, 'Show result');
  i.look();
  equal(i.button.textContent, 'Check page');
  deepEqual(i.moves, []);
});

test('the second press of a double-click, with the answer in between, does not go there', async (t) => {
  const i = open(t);
  await i.answer(i.answers.pass);
  let heard = 0;
  i.check.addEventListener('click', () => { heard++; });
  for (const detail of [2, 1]) i.button.dispatchEvent(new i.win.MouseEvent('click', { bubbles: true, detail }));
  equal(heard, 1, 'only a press of its own');
});
