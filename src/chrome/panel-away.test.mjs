// While the author writes on the page the panel is away, and it is back as the text closes. Whatever in it isn't on the
// page yet keeps it there: nothing that waits is ever hidden. Over the real editor (test-support/panel-page.mjs).
import { equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { panelPage } from '../../test-support/panel-page.mjs';
import { mountPanelAway } from './panel-away.js';

/** @param {import('node:test').TestContext} t @param {Record<string, object>} [set] */
function open(t, set) {
  const i = panelPage(t, set), { doc, editor } = i, win = /** @type {any} */ (doc.defaultView);
  const aside = /** @type {HTMLElement} */ (doc.querySelector('.inspector'));
  mountPanelAway({ doc, editor, inspector: aside });
  const at = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.querySelector(`[data-block-id=${id}]`));
  return { ...i, aside,
    fire: (/** @type {string} */ type) => doc.body.dispatchEvent(new win.Event(type, { bubbles: true })),
    text: () => /** @type {HTMLElement | null} */ (doc.querySelector('[data-slot=agility-text]')),
    /** Double-click in a block's words. @param {string} id */
    begin(id) {
      editor.focusBlock(id);
      at(id).dispatchEvent(new win.CustomEvent('dblclick', { bubbles: true, cancelable: true }));
      return sleep(5);
    },
    away: () => aside.style.visibility === 'hidden' };
}

test('it goes as a text is opened, comes back as it closes, and stands as it stood', async (t) => {
  for (const form of [false, true]) {
    const i = open(t);
    i.select('p1');
    if (form) i.press('Details');
    equal(i.away(), false);
    await i.begin('p1');
    ok(i.text());
    equal(i.away(), true);
    i.key(/** @type {HTMLElement} */ (i.text()), 'Escape');
    await sleep(5);
    equal(i.away(), false);
    equal(i.open(), form, 'the form is as open as it was');
    equal(i.focused(), 'p1', 'and the focus is on the block');
  }
});

/** @type {[string, (i: ReturnType<typeof open>) => void, RegExp][]} */
const WAITING = [
  ['a wrong field in the line', (i) => { i.select('h1'); i.type('level', '9'); }, /^Level not saved\./],
  ['a wrong field in the closed form', (i) => {
    i.select('h1');
    i.press('Details');
    i.type('anchor', 'two words');
    i.press('Details');
  }, /^Link target not saved\./],
  ['numbers for Layout', (i) => {
    i.select('h1');
    i.press('Details');
    i.press('Layout');
    i.type('row', '7');
  }, /^/],
];
for (const [what, wait, words] of WAITING) {
  test(`it stays while something waits in it: ${what}`, async (t) => {
    const i = open(t);
    wait(i);
    await i.begin('h1');
    ok(i.text(), 'the text is open');
    equal(i.away(), false);
    match(await i.said(), words);
  });
}

test('words left with another block keep it there, and it goes once they are mended', async (t) => {
  const i = open(t);
  i.select('h1');
  i.type('level', '9');
  await i.begin('p1');
  equal(i.away(), false);
  i.key(/** @type {HTMLElement} */ (i.text()), 'Escape');
  match(await i.said(), /^Your edit to Level .*\| Go to Heading$/, 'the bar says so again');
  i.press('Go to Heading');
  i.type('level', '2');
  i.box('level').blur();
  equal(i.block('h1').level, 2);
  await i.begin('p1');
  equal(i.away(), true);
});

test('a photo that is being read keeps it there, and so do words that are being composed in it', async (t) => {
  const i = open(t);
  i.select('p1');
  const group = /** @type {Element} */ (i.doc.querySelector('.inspector [data-block-type=paragraph]'));
  group.setAttribute('data-agility-unsaved', 'true');
  await i.begin('p1');
  equal(i.away(), false);
  group.setAttribute('data-agility-unsaved', 'false');
  await sleep(5);
  equal(i.away(), true, 'and it goes when the photo is in');
  i.aside.dispatchEvent(new CustomEvent('compositionstart', { bubbles: true }));
  i.fire('focusout');
  await sleep(5);
  equal(i.away(), false);
});

test('good words typed in it are on the page before it goes', async (t) => {
  const i = open(t);
  i.select('h1');
  i.type('level', '3');
  await i.begin('h1');
  equal(i.block('h1').level, 3);
  equal(i.away(), true);
});

test('it comes back only when the press that closed the text has ended', async (t) => {
  const i = open(t);
  await i.begin('p1');
  i.fire('pointerdown');
  i.editor.focusBlock('h1');
  await sleep(20);
  equal(i.text(), null);
  equal(i.away(), true, 'the pointer is still down, maybe just where it stands');
  i.fire('pointerup');
  await sleep(5);
  equal(i.away(), false);
});

test('beside the page it is a column, and stays', async (t) => {
  const i = open(t);
  /** @type {HTMLElement} */ (i.aside.parentElement).style.display = 'grid'; // as from 1660 px
  await i.begin('p1');
  ok(i.text());
  equal(i.away(), false);
});

/** Proof, Fill from a field and History as index.html and their own files make them, with what can wait in each.
 * @param {ReturnType<typeof open>} i */
function under(i) {
  const { doc } = i, make = (/** @type {string} */ tag, /** @type {Record<string, string>} */ attrs,
    /** @type {Element[]} */ ...kids) => {
    const node = doc.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    node.append(...kids);
    return node;
  };
  const status = make('div', { id: 'proof-status', tabindex: '-1' });
  const next = make('p', { id: 'proof-next', hidden: '' });
  const name = /** @type {HTMLInputElement} */ (make('input', { 'data-slot': 'input', 'aria-label': 'Field name' }));
  const question = make('div', { role: 'group', 'aria-label': 'Existing field content' });
  const note = make('p', { role: 'status' }), run = make('span', { 'data-slot': 'button' });
  const proof = make('section', { class: 'panel' }, status, next);
  const fill = make('section', { id: 'field-binding', class: 'panel' }, make('section', {},
    make('ui-input', {}, name), question, note));
  const history = make('section', { class: 'panel', 'data-slot': 'agility-history-panel' });
  /** @type {Element} */ (doc.querySelector('main')).append(make('div', { class: 'details' }, proof, fill), history,
    make('ui-button', { id: 'check' }, run));
  return { status, next, name, question, note, run,
    seen: () => Object.entries({ proof, fill, history }).filter(([, part]) =>
      /** @type {HTMLElement} */ (part).style.visibility !== 'hidden').map(([which]) => which).join() };
}

/** @param {import('node:test').TestContext} t */
function openUnder(t) {
  const i = panelPage(t), aside = /** @type {HTMLElement} */ (i.doc.querySelector('.inspector'));
  const parts = under(/** @type {any} */ (i));
  mountPanelAway({ doc: i.doc, editor: i.editor, inspector: aside });
  const begin = async () => {
    i.editor.focusBlock('p1');
    /** @type {any} */ (i.doc.querySelector('[data-block-id=p1]')).dispatchEvent(
      new CustomEvent('dblclick', { bubbles: true, cancelable: true }));
    await sleep(5);
    ok(i.doc.querySelector('[data-slot=agility-text]'));
  };
  return { ...i, ...parts, aside, begin };
}

test('Proof, Fill from a field and History are away too while the author writes, and come back', async (t) => {
  const i = openUnder(t);
  equal(i.seen(), 'proof,fill,history');
  await i.begin();
  equal(i.seen(), '');
  i.key(/** @type {HTMLElement} */ (i.doc.querySelector('[data-slot=agility-text]')), 'Escape');
  await sleep(5);
  equal(i.seen(), 'proof,fill,history');
});

/** @type {[string, string, (i: ReturnType<typeof openUnder>) => void][]} */
const ASKS = [
  ['a check that runs', 'proof', ({ run }) => run.setAttribute('data-pending', '')],
  ['a check that has answered', 'proof', ({ status }) => status.setAttribute('tabindex', '0')],
  ['what to do after a publish request', 'proof', ({ next }) => next.removeAttribute('hidden')],
  ['a field name that is typed', 'fill', ({ name, doc }) => {
    name.value = 'intro';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    equal(doc.contains(name), true);
  }],
  ['a question about what a field holds', 'fill', ({ question, doc }) => question.append(doc.createElement('p'))],
  ['why a field was not made', 'fill', ({ note }) => { note.textContent = 'There is a field with that name.'; }],
];
for (const [what, which, ask] of ASKS) {
  test(`only what waits is left: ${what}, before the text is opened and while it is open`, async (t) => {
    const before = openUnder(t);
    ask(before);
    await before.begin();
    equal(before.seen(), which);
    const during = openUnder(t);
    await during.begin();
    equal(during.seen(), '');
    ask(during);
    await sleep(5);
    equal(during.seen(), which);
    equal(during.aside.style.visibility, 'hidden', 'the panel itself has nothing that waits');
  });
}
