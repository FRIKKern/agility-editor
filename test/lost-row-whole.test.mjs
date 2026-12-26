// A row of letters typed or pasted while no text is open is named whole. A screen reader hears the first letter at
// once, and the whole row when the author stops, wherever they have gone by then. What the eye gets of a long row is in
// src/chrome/said-under-row.test.mjs. Without a browser.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { later, page } from '../test-support/bar-page.mjs';
import { asks, own, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const doc = view.document, ROW = 'we pack the boat at six and leave before anyone else is awake';
const OPEN = 'was not written: no text is open. Choose a text and press Enter to write.';
const WAS = 'was not written: no text was open.';
/** The author has stopped, and what is read then is read. */ const stops = () => later(1700);

/** What a screen reader hears of letters from now on. @param {any} t @returns {string[]} */
function hears(t) {
  /** @type {string[]} */ const heard = [], aloud = doc.querySelector('[data-slot=agility-said-aloud]');
  const ear = new view.MutationObserver((all) => heard.push(...all.flatMap(({ addedNodes }) =>
    [...addedNodes].map((each) => each.textContent ?? '')).filter((said) => /not written/.test(said))));
  ear.observe(/** @type {Element} */ (aloud), { childList: true });
  t.after(() => ear.disconnect());
  return heard;
}
/** The block is chosen by a press, and no text is open. @param {any} t @param {(t: any) => Promise<any>} [way] */
async function chosen(t, way = (t) => own(t, [], { section: startPage() })) {
  const me = await page(t, way);
  if (me.block('img')) await me.click('img');
  else {
    await me.click('p1');
    const { accept } = me.editor;
    me.editor.accept = null;
    ok(me.editor.apply({ op: 'remove-block', id: 'p1' }, 'Deleted'));
    me.editor.accept = accept;
    await me.settle();
  }
  return { ...me, heard: hears(t),
    async write(/** @type {string} */ letters) { for (const letter of letters) await me.key(letter); },
    async paste(/** @type {string} */ words) {
      me.box().dispatchEvent(Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
        { clipboardData: { files: [], types: ['text/plain'], getData: () => words } }));
      await quiet();
    } };
}

for (const [where, way] of Object.entries({ ...WAYS, 'an app that answers later': asks })) {
  test(`${where}: a long row is named whole, and heard whole when the author stops`, async (t) => {
    const me = await chosen(t, way);
    await me.write(ROW[0]);
    await later();
    deepEqual(me.heard, [`“w” ${OPEN}`], 'the first at once');
    await me.write(ROW.slice(1));
    equal(me.note(), `“${ROW}” ${OPEN}`);
    await stops();
    deepEqual(me.heard, [`“w” ${OPEN}`, `“${ROW}” ${OPEN}`]);
    await stops();
    equal(me.heard.length, 2, 'and once');
  });
}

test('one letter, or words that are pasted, are heard whole at once and not again', async (t) => {
  for (const words of ['q', ROW, 'line one\nline two']) {
    const me = await chosen(t);
    await (words === 'q' ? me.write(words) : me.paste(words));
    await stops();
    deepEqual(me.heard, [`“${words.replace('\n', ' ')}” ${OPEN}`]);
  }
});

for (const [what, row] of [['the same word twice', 'no no'], ['a comma', ', and'], ['emoji', '👍🏽 ok 👩‍👧'],
  ['from right to left', 'שלום עולם'], ['one very long word', 'a'.repeat(90)]]) {
  test(`${what}: the row is heard as it was typed`, async (t) => {
    const me = await chosen(t);
    await me.write(row);
    await stops();
    deepEqual([me.note(), me.heard.at(-1)], [`“${row}” ${OPEN}`, `“${row}” ${OPEN}`]);
  });
}

test('a page that is pasted: all of it is heard, and the last of it drawn, in whole letters', async (t) => {
  // Drawn as where there is little room.
  Object.defineProperty(view.HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 20 });
  t.after(() => { Reflect.deleteProperty(view.HTMLElement.prototype, 'offsetHeight'); });
  const me = await chosen(t), all = `${'word '.repeat(400)}${'👩‍👧'.repeat(70)}`;
  await me.paste(all);
  const { said } = /** @type {HTMLElement} */ (doc.querySelector('[data-slot=agility-key-note]')).dataset;
  await stops();
  deepEqual([me.note(), me.heard], [`“${all}” ${OPEN}`, [`“${all}” ${OPEN}`]]);
  match(said ?? '', /^“…(👩‍👧){50,60}” was not written/u);
});

test('a dead key and its letter: the row is heard with the letter', async (t) => {
  const me = await chosen(t);
  await me.write('p');
  await me.key('Dead');
  await me.key('å');
  await stops();
  deepEqual(me.heard.at(-1), `“på” ${OPEN}`);
});

test('the author clicks a text right after the row: it is heard all the same, as what was', async (t) => {
  const me = await chosen(t);
  await me.write('by six');
  await me.click('p1');
  equal(me.open(), 'p1');
  await stops();
  deepEqual(me.heard.at(-1), `“by six” ${WAS}`);
});

test('something else has taken its place in the bar: it is still heard, and the bar is left alone', async (t) => {
  const me = await chosen(t);
  await me.write('by six');
  me.editor.readOnly = true;
  await quiet();
  await me.click('p1');
  const said = me.note();
  ok(!/not written/.test(said), said);
  await stops();
  deepEqual([me.heard.at(-1), me.note()], [`“by six” ${WAS}`, said]);
});

test('two rows after each other: both are heard whole', async (t) => {
  const me = await chosen(t);
  await me.write('one two');
  await me.click('img');
  await me.write('three');
  await stops();
  deepEqual(me.heard.filter((each) => /two|three/.test(each)), [`“one two” ${WAS}`, `“three” ${OPEN}`]);
});

test('the editor is taken down before the author has stopped: nothing is read, and nothing throws', async (t) => {
  const me = await chosen(t, asks);
  await me.write('by six');
  me.editor.remove();
  await stops();
  ok(me.heard.every((each) => /“b”/.test(each)), me.heard.join());
});
