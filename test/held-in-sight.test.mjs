// The line that shows where a carried block lands is in sight whenever letting go would change the page, also when the
// place itself is outside the window, or under a bar or the panel.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { open, view } from '../test-support/held-article.mjs';

/** The bars of an ordinary window, of a phone's with the panel up, and there with a message under the upper one. */
const LOOKS = { 'a wide window': { head: 90, foot: 52, hang: 0 },
  'a phone’s width': { head: 110, foot: 300, hang: 0 },
  'a message under the row': { head: 110, foot: 300, hang: 40 } };
const HIGH = 768;

for (const [look, { head, foot, hang }] of Object.entries(LOOKS)) {
  const last = HIGH - foot;
  test(`${look}: a tall picture that reaches out of sight has its line along the edge, until its place is seen`,
    async (t) => {
      const page = open(t, 5, { high: [80, 120, 600, 80, 80], head, foot, hang }), was = page.order();
      const { top } = page.band('b2');
      page.editor.select(['b2']);
      // Down: its lower edge passes the middle of a text that is under the window.
      await page.take('b2', 300, top + 60);
      await page.move(300, top + 90);
      deepEqual(page.lines(), []);
      await page.move(300, top + 105);
      const [line] = page.lines();
      deepEqual([line.fixed, line.place, line.bottom], [true, ['3', 'false'], last - 2]);
      // The page comes up: the line stands still until its own place is there, and then goes with it.
      const end = page.band('b3').top + 80, seen = [];
      for (let by = 0; by < end - last + 60; by += 20) {
        await page.scroll(20);
        const at = page.lines().find(({ place }) => place[0] === '3');
        if (!at) break; // It has come so far that it goes past the next one too.
        seen.push(at.bottom);
      }
      ok(seen.every((y, i) => y <= last - 2 && y >= (seen[i - 1] ?? y) - 20 && y <= (seen[i - 1] ?? y)), `${seen}`);
      await page.hand.up(page.canvas, { x: 300, y: -5 });
      equal(page.order(), was);
    });

  test(`${look}: so has one that is carried up past what lies over the window`, async (t) => {
    const page = open(t, 5, { high: [80, 120, 600, 80, 80], head, foot, hang }), was = page.order();
    page.editor.select(['b2']);
    await page.scroll(400);
    const y = 300;
    await page.take('b2', 300, y);
    await page.move(300, y - 20);
    deepEqual(page.lines(), []);
    await page.move(300, y - 65);
    const [line] = page.lines();
    deepEqual([line.fixed, line.place, line.top], [true, ['1', 'true'], head + 2]);
    await page.scroll(-250);
    const [now] = page.lines();
    if (now) ok(now.top >= head + 2 && now.bottom <= last - 2);
    await page.hand.up(page.canvas, { x: 300, y: -5 });
    equal(page.order(), was);
  });

  test(`${look}: at random, a line is in sight whenever letting go changes the page, and says how`, async (t) => {
    let seed = 11, edge = 0, moved = 0;
    const chance = (/** @type {number} */ n) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor(seed / 65536) % n;
    };
    for (let round = 0; round < 50; round++) {
      const count = 3 + chance(5), high = Array.from({ length: count }, () => [40, 90, 200, 600, 900][chance(5)]);
      const page = open(t, count, { high, head, foot, hang }), ids = high.map((_, i) => `b${i}`);
      const all = high.reduce((sum, each) => sum + each, 0);
      await page.scroll(chance(Math.max(1, all - 300)));
      const within = page.bands().filter((each) => each.top < last - 10 && each.top + each.high > head + 10);
      const own = within[chance(within.length)];
      if (!own) { page.editor.remove(); continue; }
      const some = chance(3) ? [own.id] : ids.filter((id) => id === own.id || !chance(3));
      page.editor.select(some);
      const from = Math.max(own.top, head) + 2, to = Math.min(own.top + own.high, last) - 2;
      const y = from + chance(Math.max(1, to - from));
      const was = page.order(), places = page.places(), x = 300;
      await page.take(own.id, x, y);
      let at = [x, y];
      for (let turn = 1 + chance(3); turn; turn--) {
        at = [x + (chance(2) ? 0 : chance(400) - 200), chance(2) ? head + chance(last - head)
          : Math.max(1, Math.min(HIGH - 1, y + chance(200) - 100))];
        await page.move(at[0], at[1]);
        if (!chance(3)) await page.scroll(chance(300) - 150);
      }
      const lines = page.lines(), said = `round ${round}: ${some} of ${count}, ${JSON.stringify(lines)}`;
      await page.letGo(at[0], at[1]);
      const now = page.order(), same = now === was && page.places() === places;
      equal(lines.length > 0, !same, `${said} from ${x}, ${y} to ${at}: ${now}`);
      const level = lines.find(({ upright }) => !upright);
      if (level) {
        const index = Number(level.place[0]), before = level.place[1] === 'true';
        const rest = ids.filter((id) => !some.includes(id));
        rest.splice(rest.indexOf(ids[index]) + Number(!before), 0, ...ids.filter((id) => some.includes(id)));
        equal(now, rest.join(), said);
        ok(level.top >= head && level.bottom <= last, said);
        moved++;
        if (level.fixed) edge++;
      } else if (lines.length) {
        ok(lines.some((each) => Math.min(each.bottom, last) - Math.max(each.top, head) >= 20), said);
      }
      page.editor.remove();
    }
    ok(moved > 15 && edge > 5, `${moved} moved, ${edge} with the line along the edge`);
  });
}
equal(view.innerHeight, HIGH);

test('while the hand is outside the window no line is seen, since letting go there changes nothing', async (t) => {
  for (const id of ['b1', 'b2']) {
    const page = open(t, 5), { top } = page.band(id), was = [page.order(), page.places()];
    page.editor.select([id]);
    await page.take(id, 300, top + 40);
    const seen = [];
    for (const [x, y] of [[300, top + 100], [300, -4], [300, top + 100], [300, HIGH + 4], [-4, top + 45]]) {
      await page.move(x, y);
      seen.push(page.lines().length);
    }
    deepEqual(seen, [1, 0, 1, 0, 0], id);
    await page.letGo(-4, top + 45);
    deepEqual([page.order(), page.places()], was);
    page.editor.remove();
  }
});

test('pulled after the page has scrolled under a press, the block is in the hand and not where it was', async (t) => {
  for (const id of ['b1', 'b2']) {
    const page = open(t, 8), { top } = page.band(id), at = () => page.canvas.parentElement
      .querySelector('[data-held] [data-block-id]').getBoundingClientRect().top;
    page.editor.select([id]);
    await page.take(id, 300, top + 40);
    await page.scroll(100);
    await page.move(300, top + 45);
    equal(at(), top + 5, `${id}, as far from the hand as when it was pressed`);
    await page.scroll(60);
    await page.move(300, top + 50);
    equal(at(), top + 10);
    ok(page.lines().length, 'and it has come past the next one');
    page.editor.remove();
  }
});

test('a page that scrolls while a block is only pressed lifts nothing, and nothing is stored', async (t) => {
  const page = open(t, 5), { top } = page.band('b1'), was = [page.order(), page.places()];
  await page.take('b1', 300, top + 40);
  await page.scroll(120);
  await page.move(301, top + 41);
  deepEqual([page.lines(), page.held()], [[], false]);
  await page.letGo(301, top + 41);
  deepEqual([page.order(), page.places()], was);
});
