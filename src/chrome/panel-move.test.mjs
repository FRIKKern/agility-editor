// Move up and Move down take the same road as Alt and an arrow: the same steps, the same words, and one Undo each.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { movePage } from '../../test-support/move-page.mjs';
import { panelPage } from '../../test-support/panel-page.mjs';
import { wholePage } from '../../test-support/whole-page.mjs';

const order = (/** @type {any} */ i) => i.editor.section.blocks.map((/** @type {any} */ { id }) => id);
const parent = (/** @type {any} */ i) => i.doc.querySelector('[data-slot=agility-moves]').parentElement.dataset.slot;

test('a press moves the block one step, as Alt and the arrow do, and each is one Undo', async (t) => {
  for (const [label, key] of [['Move down', 'ArrowDown'], ['Move up', 'ArrowUp']]) {
    const pressed = panelPage(t), page = JSON.stringify(pressed.editor.section);
    pressed.select('p1');
    pressed.press(label);
    await sleep(20);
    const after = JSON.stringify(pressed.editor.section), words = await pressed.said();
    ok(after !== page, `${label} changes the page`);
    ok(pressed.editor.undo());
    equal(JSON.stringify(pressed.editor.section), page, 'one Undo');

    const keyed = panelPage(t);
    keyed.select('p1');
    const block = /** @type {HTMLElement} */ (keyed.doc.querySelector('[data-block-id=p1]'));
    block.focus();
    const win = /** @type {any} */ (keyed.doc.defaultView);
    for (const [type, k, altKey] of /** @type {const} */ ([['keydown', key, true], ['keyup', 'Alt', false]])) {
      block.dispatchEvent(new win.KeyboardEvent(type, { key: k, altKey, bubbles: true, cancelable: true }));
    }
    await sleep(20);
    deepEqual([after, words], [JSON.stringify(keyed.editor.section), await keyed.said()], 'just as by key');
  }
});

test('two presses are two steps and two Undo, and the focus stays on the button', async (t) => {
  const i = panelPage(t), page = JSON.stringify(i.editor.section);
  i.select('h1');
  const button = i.button('Move down');
  button.tabIndex = 0;
  for (let n = 0; n < 2; n++) {
    button.focus();
    button.click();
    await sleep(20);
    equal(i.doc.activeElement === button, true, `press ${n + 1}`);
  }
  equal(i.editor.selected[0], 'h1');
  ok(i.editor.undo());
  ok(JSON.stringify(i.editor.section) !== page, 'the first step is still there');
  ok(i.editor.undo());
  equal(JSON.stringify(i.editor.section), page);
  deepEqual(order(i)[0], 'h1');
});

/** @param {any} i @param {string} label */
const dimmed = (i, label) => i.button(label).closest('ui-button').hasAttribute('disabled');

for (const [name, article] of /** @type {const} */ ([['an article', true], ['a free page', false]])) {
  test(`press after press goes all the way in ${name}, and the focus stays as the button dims`, async (t) => {
    const i = panelPage(t);
    if (article) i.editor.section = movePage();
    const last = order(i).at(-1), first = article ? 'h1' : i.editor.section.blocks[0].id;
    i.select(first);
    deepEqual([dimmed(i, 'Move up'), dimmed(i, 'Move down')], [true, false], 'the first block');
    const button = i.button('Move down');
    button.tabIndex = 0;
    button.focus();
    let presses = 0;
    for (; !dimmed(i, 'Move down') && presses < 60; presses++) {
      const page = JSON.stringify(i.editor.section);
      button.click();
      await sleep(20);
      equal(i.doc.activeElement === button, true, `press ${presses + 1}`);
      ok(JSON.stringify(i.editor.section) !== page, `press ${presses + 1} moves it`);
    }
    ok(presses > 1 && presses < 60, `${presses} presses`);
    if (article) {
      deepEqual([presses, order(i).at(-1)], [4, first], 'one press for each block');
      i.select(last);
      equal(dimmed(i, 'Move down'), false, 'the one that was last can go down again');
      i.select(first);
    }
    deepEqual([dimmed(i, 'Move up'), dimmed(i, 'Move down')], [false, true], 'as low as it goes');
    equal(button.closest('ui-button')?.hasAttribute('focusable-when-disabled'), true, 'it can keep the focus');
    const page = JSON.stringify(i.editor.section);
    button.click();
    await sleep(20);
    equal(JSON.stringify(i.editor.section), page, 'one press more changes nothing');
  });
}

test('words in Edit paragraph that are not finished are never taken by a move', async (t) => {
  const i = wholePage(t);
  i.select('p1');
  i.press('Edit paragraph');
  await sleep(10);
  const box = () => /** @type {HTMLTextAreaElement | null} */ (
    i.doc.querySelector('[aria-label="Edit paragraph"][role=group] textarea'));
  const page = JSON.stringify(i.editor.section), form = /** @type {HTMLTextAreaElement} */ (box());
  form.value = 'My new words';
  form.dispatchEvent(new (/** @type {any} */ (i.doc.defaultView)).Event('input', { bubbles: true }));
  for (const label of ['Move down', 'Move up']) {
    i.press(label);
    await sleep(20);
    equal(box()?.value, 'My new words', label);
    equal(JSON.stringify(i.editor.section), page);
    equal(await i.said(), 'Finish or cancel the edit that is open first.');
  }
  i.press('Cancel paragraph');
  i.press('Move down');
  await sleep(20);
  ok(JSON.stringify(i.editor.section) !== page, 'then it moves');
});

test('numbers in Layout that are not applied are not taken either', async (t) => {
  const i = panelPage(t);
  i.select('p1');
  i.press('Details');
  i.press('Layout');
  i.type('row', '7');
  const page = JSON.stringify(i.editor.section);
  i.press('Move down');
  await sleep(20);
  deepEqual([i.box('row').value, JSON.stringify(i.editor.section)], ['7', page]);
  ok((await i.said()).includes('Finish or cancel the edit that is open first.'));
});

test('the page follows the block, and the button stays under the hand', async (t) => {
  const i = panelPage(t), win = /** @type {any} */ (i.doc.defaultView), { scrollTo } = win;
  const proto = win.HTMLElement.prototype, into = proto.scrollIntoView;
  let page = 0, brought = '';
  /** How far the page can go before the button's row, which sticks to the window's edge, goes with it. */
  let sticks = Infinity;
  t.after(() => {
    win.scrollTo = scrollTo;
    proto.scrollIntoView = into;
    delete win.scrollY;
  });
  Object.defineProperty(win, 'scrollY', { configurable: true, get: () => page });
  win.scrollTo = (/** @type {{ top: number }} */ { top }) => { page = top; };
  proto.scrollIntoView = function () { page += 260; brought = this.dataset.blockId; };
  const row = /** @type {any} */ (i.doc.querySelector('[data-slot=agility-moves]'));
  row.getBoundingClientRect = () => ({ top: 800 - Math.max(0, page - sticks) });
  i.select('p1');
  i.press('Move down');
  await sleep(40);
  deepEqual([brought, page], ['p1', 260]);
  // Half a pixel is only how the browser rounds: the page still follows.
  sticks = page + 259.5;
  i.press('Move up');
  await sleep(40);
  equal(page, 520, 'half a pixel');
  // It sticks part of the way: 200 px more at the page's end, 60 px under the header, or not at all.
  for (const more of [200, 60, 0]) {
    const was = page;
    sticks = was + more;
    const { top } = row.getBoundingClientRect();
    i.press(more === 60 ? 'Move up' : 'Move down');
    await sleep(40);
    deepEqual([page, row.getBoundingClientRect().top], [was, top], `${more} px: the page is where it was`);
  }
});

test('a locked page takes no press', async (t) => {
  const i = panelPage(t);
  i.select('p1');
  equal(dimmed(i, 'Move down'), false);
  i.editor.toggleAttribute('readonly', true);
  await sleep(5);
  equal(dimmed(i, 'Move down'), true);
});

test('on a wide window they are words in the line, in one place for every kind of block', (t) => {
  const i = panelPage(t);
  for (const id of ['h1', 'p1', 'img', 'a1']) {
    i.select(id);
    const line = [...i.doc.querySelectorAll('[data-slot=agility-line-actions] ui-button')]
      .filter((node) => !node.closest('[hidden]')).map((node) => node.textContent?.trim());
    deepEqual(line, ['Move up', 'Move down', 'Details', 'Layout', 'Delete block'], id);
  }
  equal(i.doc.querySelectorAll('[data-slot=agility-moves]').length, 1, 'and not under Layout too');
});

test('with less room they are arrows in the same place, whatever is chosen, and beside the name on a phone', (t) => {
  const i = panelPage(t, {}, false);
  for (const id of ['p1', 'img']) {
    i.select(id);
    equal(parent(i), 'agility-line-actions', id);
    equal(i.button('Move up').textContent, '↑');
  }
  i.narrower();
  equal(parent(i), 'agility-panel-add');
  equal(i.button('Move up').textContent, '↑');
  equal(i.button('Move up').getAttribute('aria-label'), 'Move up', 'and it is called the same');
});

test('in the column beside the page they are words in sight, after Apply and before Layout', async (t) => {
  const i = panelPage(t), main = /** @type {HTMLElement} */ (i.doc.querySelector('main'));
  main.style.display = 'grid'; // as from 1660 px
  i.select('p1');
  const row = /** @type {HTMLElement} */ (i.doc.querySelector('[data-slot=agility-moves]'));
  equal(row.previousElementSibling?.getAttribute('aria-label'), 'Apply', 'Tab from the last field comes to Apply');
  equal(/** @type {HTMLElement} */ (row.nextElementSibling).dataset.slot, 'agility-place-toggle');
  equal(row.closest('[hidden]'), null, 'Layout is closed, and they are there');
  equal(i.button('Move up').textContent, 'Move up');
  i.select();
  equal(row.hidden, true, 'nothing to move');
});

test('for several blocks there are none: they go together with Alt and the arrow', (t) => {
  const i = panelPage(t);
  i.select('h1', 'p1');
  equal(/** @type {HTMLElement} */ (i.doc.querySelector('[data-slot=agility-moves]')).hidden, true);
});

test('with text so large that they have no room on a phone, they are words in the form', (t) => {
  const i = panelPage(t, {}, true, true);
  i.select('p1');
  i.narrower();
  const row = /** @type {HTMLElement} */ (i.doc.querySelector('[data-slot=agility-moves]'));
  equal(row.previousElementSibling?.getAttribute('aria-label'), 'Apply', 'Tab from the last field comes to Apply');
  equal(/** @type {HTMLElement} */ (row.nextElementSibling).dataset.slot, 'agility-place-toggle');
  equal(i.button('Move up').textContent, 'Move up');
  // One goes under the other where the two are wider than the form. In the line they stand side by side.
  deepEqual([row.style.flexWrap, row.style.minWidth, row.style.flexShrink], ['wrap', '0', '1']);
});

test('on a phone the line has the name, the arrows, + Block and Details, and the form the rest', async (t) => {
  const i = panelPage(t), aside = /** @type {HTMLElement} */ (i.doc.querySelector('.inspector'));
  i.select('p1');
  i.narrower();
  equal(aside.getAttribute('data-line'), 'phone');
  const names = () => [...aside.querySelectorAll('h2, ui-button')].filter((node) => !node.closest('[hidden]')
    && (aside.hasAttribute('data-open') || !node.closest('[data-form], [data-block-type]')))
    .map((node) => node.getAttribute('aria-label') ?? node.textContent);
  deepEqual(names(), ['Paragraph', 'Move up', 'Move down', 'Details']); // + Block is not in this page
  i.press('Details');
  deepEqual(names().slice(-6), ['Layout', 'Delete block', 'Paragraph', 'Move up', 'Move down', 'Details']);
});
