// The card a block lies on in the hand and as it lands: never blank, never two, and nothing shows the block's frame or
// its handles before all the blocks are at rest. The same for the ones that go past it, over the hand. All is told by
// what is seen, and not by what is in the page.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { AIR, article, openRoom, quiet, sleep, view } from '../test-support/held-room.mjs';

/** One sheet, whole, under what the block shows, and as far out from it as it should be. */
const CARD = [{ left: -16, top: AIR - 12, seen: 1, under: true }];
const KINDS = { 'a picture': { type: 'figure', src: 'https://a.example/a.png', alt: 'A', caption: 'Under it' },
  'a form': { type: 'form', title: 'Join', submitLabel: 'Send', fields: [{ id: 'e', type: 'email', label: 'Email' }] },
  'a table': { type: 'table', head: ['Route', 'Hours'], rows: [['Coast', '4']] },
  'a text': { type: 'paragraph', text: 'Words' } };

/** Takes `id` by what is seen of it, and carries it. @param {any} page @param {string} id @param {number[][]} by */
async function carry(page, id, by) {
  const { left, top } = page.node(id).firstElementChild.getBoundingClientRect(), x = left + 40, y = top + 10;
  await page.take(id, x, y);
  for (const [dx, dy] of by) await page.move(x + dx, y + dy);
  const [dx, dy] = by[by.length - 1];
  return { x: x + dx, y: y + dy };
}
const escape = (/** @type {any} */ page) => page.node('b1')
  .dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

for (const [what, block] of Object.entries(KINDS)) for (const z of [-1, 0, 3]) {
  test(`${what} on layer ${z} is seen on its paper, in the hand and as it lands`, async (t) => {
    const own = /** @type {any} */ (article(6));
    own.blocks[2] = { id: 'b2', ...block };
    own.layout.frames.wide.places.b2.z = z;
    const page = openRoom(t, 6, { page: own }), at = await carry(page, 'b2', [[0, 5], [10, 90]]);
    equal(page.node('b2').style.zIndex, `${z}`);
    deepEqual(page.inHand('b2'), CARD);
    await page.letGo(at.x, at.y);
    equal(page.order(), 'b0,b1,b3,b2,b4,b5');
    deepEqual(page.looks('b2').paper, CARD);
    await page.rest();
    deepEqual(page.left(), []);
  });
}

/** A link of its own to press, as the page's own styles draw it, and what is seen of it and beside it.
 * @type {Record<string, { more: object, card: boolean, beside?: string }>} */
const LINKS = { 'with a place to go': { more: { href: 'https://a.example/' }, card: true },
  'whose field has no value yet': { more: { binding: { field: 'cta', mode: 'link' } }, card: false },
  'with a hint under it': { more: {}, card: false, beside: 'small' },
  'with its label open': { more: { href: 'https://a.example/' }, card: false, beside: 'textarea' } };
for (const [what, { more, card, beside }] of Object.entries(LINKS)) {
  test(`an action ${what} ${card ? 'lies on paper' : 'has none, that would go home without it'}`, async (t) => {
    const own = /** @type {any} */ (article(6)), css = view.document.createElement('style');
    css.textContent = 'a[data-slot=agility-action] { display: inline-block }';
    view.document.head.append(css);
    t.after(() => css.remove());
    own.blocks[2] = { id: 'b2', type: 'action', label: 'Read more', ...more };
    const page = openRoom(t, 6, { page: own, accept: () => ({ rev: '2', field_revs: {} }) });
    if (beside === 'textarea') {
      page.editor.focusBlock('b2');
      view.document.activeElement?.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      const box = page.node('b2').querySelector('textarea');
      box.setRangeText(' mine', 4, 4, 'end');
      box.dispatchEvent(new view.Event('input', { bubbles: true }));
      ok(page.editor.apply({ op: 'patch-block', id: 'b2', set: { label: 'Theirs' } }, 'Changed'));
      await quiet();
    }
    const seen = () => [...page.node('b2').children].slice(1).map(({ localName }) => localName)
      .filter((name) => name === 'small' || name === 'textarea');
    deepEqual(seen(), beside ? [beside] : []);
    await carry(page, 'b2', [[0, 5], [10, 90]]);
    deepEqual(page.inHand('b2'), card ? CARD : []);
    escape(page);
    await sleep(40);
    deepEqual([page.looks('b2').paper, seen()], [card ? CARD : [], beside ? [beside] : []]);
    await page.rest();
    deepEqual(page.left(), []);
  });
}

for (const [what, block] of Object.entries(KINDS)) for (const dx of [30, 22, 38]) {
  test(`${what} taller than the window, ${dx} px to the side on a free grid: where it lands is seen`, async (t) => {
    const { layout: { article: _, ...layout }, ...own } = /** @type {any} */ (article(6));
    own.blocks[2] = { id: 'b2', ...block };
    const page = openRoom(t, 6, { page: { ...own, layout }, high: [80, 80, 1300, 80, 80, 80] });
    await page.scroll(460);
    const { top, high } = page.band('b2');
    ok(top < -100 && top + high > view.innerHeight + 100, 'its upper and lower edge are out of sight');
    await page.take('b2', 300, 400);
    for (const x of [5, dx]) await page.move(300 + x, 400);
    const { left: from, right: to } = page.card(), ghost = page.canvas.querySelector('[data-slot=agility-ghost]');
    const at = (/** @type {any} */ node, /** @type {string} */ side) => parseFloat(node?.style[side]) || 0;
    const frame = ghost.firstElementChild, left = at(ghost, 'left') + at(frame, 'left');
    const right = at(ghost, 'left') + at(ghost, 'width') - at(frame, 'right');
    equal(ghost.style.visibility, '');
    equal((left + right) / 2, 150 + 240, 'one column to the side');
    // The sheet has an edge of 1 px outside it. Each side of the frame is 3 px.
    const seen = Math.max(0, Math.min(3, from - 1 - left)) + Math.max(0, Math.min(3, right - to - 1));
    ok(seen >= 3, `${seen} px of its upright sides are seen`);
    await page.letGo(300 + dx, 400);
    await page.rest();
    deepEqual(page.left(), []);
  });
}

test('let go right at its place it lies on paper, without its frame, till the one it passed is there', async (t) => {
  const page = openRoom(t, 6);
  page.editor.select(['b1']);
  const at = await carry(page, 'b1', [[0, 30], [0, 80]]);
  // The other one has half its way to go.
  page.pass(100);
  await page.letGo(at.x, at.y);
  equal(page.order(), 'b0,b2,b1,b3,b4,b5');
  const glide = page.running.filter(({ keys }) => keys[0].transform).map(({ id }) => id);
  ok(glide.includes('b2') && !glide.includes('b1'), `the others glide: ${glide}`);
  for (const ms of [0, 100, 99]) {
    page.pass(ms);
    const { paper, frame, line, handles } = page.looks('b1');
    deepEqual([paper, frame, line], [CARD, 'transparent', 'transparent']);
    ok(handles.length && handles.every((/** @type {number} */ seen) => seen === 0), `${handles}`);
  }
  page.pass(51);
  const { paper: [{ seen }], frame } = page.looks('b1');
  deepEqual([seen, frame], [0.5, 'coming'], 'the one goes as the other comes');
  await page.rest();
  const { paper, handles, ...own } = page.looks('b1');
  deepEqual([paper, own], [[], { frame: 'own', line: 'own' }]);
  ok(handles.every((/** @type {number} */ each) => each === 1));
});

test('let go where it was taken, with nothing on its way, it gets no paper', async (t) => {
  const page = openRoom(t, 6), at = await carry(page, 'b1', [[0, 30], [0, 0]]);
  await page.letGo(at.x, at.y);
  deepEqual([page.running, page.looks('b1').paper, page.left()], [[], [], []]);
});

for (const [id, what] of [['b1', 'a text'], ['b2', 'a picture']]) {
  test(`${what} that is taken again while it lands lies on one paper, and leaves its place open`, async (t) => {
    const page = openRoom(t, 6), rest = page.node(id).firstElementChild.getBoundingClientRect().top;
    page.editor.select([id]);
    await carry(page, id, [[0, 30], [10, 80]]);
    escape(page);
    await sleep(40);
    deepEqual(page.looks(id).paper.length, 1);
    page.pass(100);
    equal(page.node(id).firstElementChild.getBoundingClientRect().top, rest + 40, 'half way home');
    const at = await carry(page, id, [[0, 5]]);
    deepEqual(page.inHand(id), CARD);
    const { top, high } = page.band(id);
    deepEqual(page.place(), { top, bottom: top + high });
    deepEqual(page.looks(id).paper, [], 'no paper is left on the page');
    page.pass(200);
    deepEqual(page.inHand(id), CARD);
    await page.letGo(at.x, at.y);
    deepEqual(page.looks(id).paper, CARD);
    await page.rest();
    deepEqual(page.left(), []);
  });
}

test('the paper goes also when something ends its animation', async (t) => {
  const page = openRoom(t, 6);
  await carry(page, 'b1', [[0, 30], [10, 80]]);
  escape(page);
  await sleep(40);
  deepEqual(page.looks('b1').paper, CARD);
  for (const one of [...page.running]) one.cancel();
  await quiet();
  deepEqual([page.looks('b1').paper, page.left()], [[], []]);
});

test('taken again while all are on their way home, the others stand and pass as after a rest', async (t) => {
  /** What is seen as b1 is carried past b2. @type {any[]} */ const seen = [];
  for (const again of [false, true]) {
    const page = openRoom(t, 6), { top } = page.band('b1');
    page.editor.select(['b1']);
    if (again) {
      await carry(page, 'b1', [[0, 30], [0, 80]]);
      page.pass(150);
      escape(page);
      await sleep(40);
      deepEqual(page.looks('b2').paper, CARD, 'it lands on paper too: it is on its way past');
      page.pass(100);
      ok(page.node('b2').firstElementChild.getBoundingClientRect().top < page.band('b2').top + AIR, 'and isn’t home');
    }
    await page.take('b1', 300, top + 20);
    for (const dy of [5, 70]) await page.move(300, top + 20 + dy);
    deepEqual(page.inHand('b2', 'past'), CARD, 'one paper');
    await page.rest();
    seen.push([page.others(['b1']), page.place()]);
    await page.letGo(300, top + 90);
    await page.rest();
    deepEqual([page.order(), page.left()], ['b0,b2,b1,b3,b4,b5', []]);
    page.editor.remove();
  }
  deepEqual(seen[1], seen[0]);
});
