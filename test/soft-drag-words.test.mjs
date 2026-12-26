// A block that is carried lifts as a card, whole, and lands with its frame last. However it ends, and whatever comes in
// between, every word on the page is there once, in its own block, and nothing of the drag is left.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { openRoom, quiet, sleep, view } from '../test-support/held-room.mjs';

const TEXT = '[data-slot=agility-text]', HOME = 'b0,b1,b2,b3,b4,b5', MOVED = 'b0,b2,b3,b1,b4,b5';
const TITLES = { b0: 'Title', b1: 'Words of 1', b2: '', b3: 'Words of 3', b4: 'Words of 4', b5: '' };

/** Writes in `id`, and somebody else changes it, so what is written stays in the open text. @param {any} page
 * @param {string} id */
async function write(page, id) {
  page.editor.focusBlock(id);
  view.document.activeElement?.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  const box = page.node(id).querySelector(TEXT);
  box.setRangeText(' mine', 5, 5, 'end');
  box.dispatchEvent(new view.Event('input', { bubbles: true }));
  ok(page.editor.apply({ op: 'patch-block', id, set: { text: 'Theirs' } }, 'Changed'));
  await quiet();
  return box;
}

/** How a drag of b1 past b2 and b3 ends, or what comes in the middle of it, and the order after it. `at` is where the
 * hand is. @type {Record<string, (page: any, at: { x: number, y: number }) => Promise<string>>} */
const ENDS = {
  'let go': async (page, { x, y }) => { await page.letGo(x, y); return MOVED; },
  'let go at home': async (page, { x, y }) => {
    await page.move(x, y - 200);
    await page.letGo(x, y - 200);
    return HOME;
  },
  'let go outside the window': async (page, { x }) => { await page.letGo(x, -20); return HOME; },
  Escape: async (page) => {
    page.node('b1').dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return HOME;
  },
  'the pointer is lost': async (page, at) => { page.hand.send(page.canvas, 'pointercancel', at); return HOME; },
  'the window loses the focus': async () => { view.dispatchEvent(new view.Event('blur')); return HOME; },
  'somebody else’s change': async (page, { x, y }) => {
    const { section } = page.editor, next = structuredClone(section);
    next.blocks[4].text = 'Changed';
    page.editor.section = next;
    await page.move(x, y + 3);
    await page.letGo(x, y + 3);
    return HOME;
  },
  'the page scrolls, and it is let go': async (page, { x, y }) => {
    await page.scroll(60);
    await page.move(x, y - 60);
    await page.letGo(x, y - 60);
    return MOVED;
  },
  'the page is laid out anew, and it is let go': async (page, { x, y }) => {
    page.grow(2, 40);
    await page.move(x, y + 40);
    await page.letGo(x, y + 40);
    return MOVED;
  },
};

for (const [end, how] of Object.entries(ENDS)) for (const open of ['', 'b1', 'b3']) for (const still of [true, false]) {
  if (open && end === 'somebody else’s change') continue; // Its own tests: open-text-stays.test.mjs.
  const said = open ? `, with words in ${open === 'b1' ? 'it' : 'a text it is carried past'}` : '';
  test(`${end}${still ? '' : ' while the others are on their way'}${said}: all words are there`, async (t) => {
    let rev = 1;
    const page = openRoom(t, 6, { accept: () => ({ rev: `${++rev}`, field_revs: {} }) });
    const box = open && await write(page, open), was = page.words(), x = 300, y = page.band('b1').top + 20;
    await page.take('b1', x, y);
    await page.move(x, y + 30);
    await page.move(x, y + 180);
    ok(page.held());
    if (still) await page.rest();
    const order = await how(page, { x, y: y + 180 });
    await sleep(60);
    await page.rest();
    equal(page.order(), order);
    const words = new Map(was.map(([id, each]) => [id, each]));
    if (end === 'somebody else’s change') words.set('b4', 'Changed');
    deepEqual(page.words(), order.split(',').map((id) => [id, words.get(id)]));
    deepEqual(page.left(), []);
    if (!box) return;
    ok(box.isConnected && page.node(open).contains(box) && box.value === 'Words mine of ' + open[1], box.value);
  });
}

for (const answer of ['yes', 'no', 'never']) for (const open of ['', 'b1', 'b3']) {
  test(`an app that answers late says ${answer}${open && `, with words open in ${open}`}: all words are there`,
    async (t) => {
      let late = false, rev = 1;
      /** @type {((well: boolean) => void)[]} */ const waiting = [], yes = () => ({ rev: `${++rev}`, field_revs: {} });
      const page = openRoom(t, 6, { accept: () => !late ? yes() : new Promise((done, fail) => {
        waiting.push((well) => well ? done(yes()) : fail(new Error('No room')));
      }) });
      const box = open && await write(page, open), was = new Map(page.words()), y = page.band('b1').top + 20;
      late = true;
      await page.take('b1', 300, y);
      await page.move(300, y + 30);
      await page.move(300, y + 180);
      await page.letGo(300, y + 180);
      await page.rest();
      deepEqual([page.held(), waiting.length], [true, 1], 'it waits where it was let go');
      const words = (/** @type {string} */ order) => order.split(',').map((id) => [id, was.get(id)]);
      const now = page.words();
      deepEqual(now, words(now.map(([id]) => id).join()), 'and all words are there meanwhile');
      if (answer === 'never') return;
      waiting[0](answer === 'yes');
      await sleep(80);
      await page.rest();
      const order = answer === 'yes' ? MOVED : HOME;
      deepEqual([page.order(), page.held(), page.words(), page.left()], [order, false, words(order), []]);
      if (box) ok(box.isConnected && page.node(open).contains(box));
    });
}

test('it lifts whole: words and paper at once, where the words stood, also a picture', async (t) => {
  for (const id of ['b1', 'b2']) {
    const page = openRoom(t, 6), y = page.band(id).top + 20, { top } = page.band(id);
    await page.take(id, 300, y);
    const { running } = page;
    page.hand.send(page.canvas, 'pointermove', { x: 300, y: y + 5 }, { buttons: 1 });
    const block = page.editor.querySelector(`[data-held] [data-block-id=${id}]`), sheet = block?.previousElementSibling;
    ok(sheet?.getAttribute('aria-hidden') && sheet.children.length, `${id} lies on paper`);
    equal(block.getBoundingClientRect().top, top + 5);
    equal(page.node(id).firstElementChild.style.visibility, 'hidden', 'and is no longer under it');
    deepEqual(running, [], 'nothing of it comes later');
    await page.letGo(300, y + 5);
    page.editor.remove();
  }
});

test('it lands with its frame last, and all that glides takes the same time', async (t) => {
  for (const end of ['let go', 'Escape']) {
    const page = openRoom(t, 6), x = 300, y = page.band('b1').top + 20;
    page.editor.select(['b1']);
    await page.take('b1', x, y);
    for (const dy of [30, 180]) await page.move(x + 10, y + dy);
    await page.rest();
    await ENDS[end](page, { x: x + 10, y: y + 180 });
    await sleep(40);
    const flies = page.running.filter(({ keys }) => keys[0].transform);
    ok(flies.length >= 2, 'the words and their paper');
    deepEqual([...new Set(flies.map(({ how }) => `${how.duration} ${how.easing}`))], ['200 ease-out'], end);
    const [frame] = page.running.filter(({ id, keys }) => id === 'b1' && keys[0].borderColor && keys[1].offset);
    ok(frame && Math.abs(frame.keys[1].offset * frame.how.duration - 200) < 0.01, 'its frame is away till it is there');
    const paper = page.running.find(({ id, keys, how }) => id === 'b1' && keys[1].opacity === 0 && how.delay);
    equal(paper?.how.delay, 200, 'and the paper goes then');
    page.editor.remove();
  }
});
