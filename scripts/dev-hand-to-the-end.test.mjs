// In Chrome with a mouse: a block that is carried stays under the pointer past every end of a page so short that it
// ends inside the window: below its last block, above its first and past its sides. Fluid stops it at its grid. The
// page gets no wider or longer by it, and Escape brings it home. The place where it lands stands open in the window, or
// a line shows it, where the edge of the block in front is out of sight. Over words that line would look as if they
// were struck out, so it lies under them, and comes out on both sides.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { editor, node, openPage, OPTIONS } from '../test-support/held-page.mjs';
import { until } from '../test-support/look-tab.mjs';

const LONG = 'Bring a warm coat. The wind is colder out there than it looks from the bank.';
const TEXTS = ['', ...Array.from({ length: 6 }, (_, i) => i === 2 ? LONG : 'Bring a warm coat.')];
/** The line, and what is in the hand: how far the line comes out on its left and right side, in px, and whether it is
 * drawn over it. What lies on the canvas is under it. */
const LINE = `(() => { const all = [...document.querySelectorAll('[data-landing]')], [line] = all;
  const held = document.querySelector('[data-held]'), over = line?.closest('[data-above]');
  const boxes = [...held.querySelectorAll(':scope > div > [aria-hidden], [data-block-id] > figure')]
    .map((el) => el.getBoundingClientRect()), r = line?.getBoundingClientRect();
  const z = (el) => Number(getComputedStyle(el).zIndex);
  return r && { n: all.length,
    inside: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
    left: Math.min(...boxes.map((o) => o.left)) - r.left, right: r.right - Math.max(...boxes.map((o) => o.right)),
    over: !!over && z(over) >= z(held) && line.checkVisibility({ visibilityProperty: true }) }; })()`;

/** Whether an open place is in the window. */
const OPEN = `[...document.querySelectorAll('[data-slot=agility-place]')].some((el) => {
  const r = el.getBoundingClientRect(); return r.height > 10 && r.bottom > 0 && r.top < innerHeight; })`;

/** The second is a page of narrow blocks. @type {[number, number[]][]} */
const PAGES = [[1440, [5, 21]], [1440, [10, 15]], [390, [5, 21]]];

const HELD = [['a picture', 'b5'], ['a text', 'b3'], ['a part of the page', 'b3', 'b2'],
  ['a text with a picture', 'b5', 'b4']];

for (const [width, columns] of PAGES) for (const [what, id, more] of HELD) {
  test(`at ${width} px, columns ${columns}, ${what} stays under the pointer past every end of the page`, OPTIONS,
    async (t) => {
      const me = await openPage(t, 7, width, 'light', TEXTS, columns);
      const { evaluate, mouse, spot, order, key, paint } = me, was = await order();
      const size = () => evaluate(`[document.documentElement.scrollWidth, document.documentElement.scrollHeight,
        document.documentElement.clientWidth, visualViewport.scale]`);
      const mine = `document.querySelector('[data-held] [data-block-id="${id}"]')`;
      for (const [way, across, down] of /** @type {[string, number, number][]} */ ([
        ['down', 0, 1], ['up', 0, -1], ['left', -1, 0], ['right', 1, 0]])) {
        if (more) await evaluate(`${editor}.select(['${more}', '${id}']); true`);
        await paint();
        const from = await spot(id);
        /** @type {number[]} */ let pages = [];
        const to = { x: across ? across < 0 ? 6 : width - 6 : from.x, y: down ? down < 0 ? 110 : 820 : from.y };
        const taken = await evaluate(`(() => { const r = ${node(id)}.firstElementChild.getBoundingClientRect();
          return [r.left - ${from.x}, r.top - ${from.y}]; })()`);
        await mouse('mousePressed', from, 1);
        for (let i = 1; i <= 8; i++) {
          const at = { x: from.x + (to.x - from.x) * i / 8, y: from.y + (to.y - from.y) * i / 8 };
          await mouse('mouseMoved', at, 1);
          await paint();
          const held = await evaluate(`(() => { const r = ${mine}?.firstElementChild.getBoundingClientRect();
            return r && [r.left - ${at.x}, r.top - ${at.y}]; })()`);
          ok(held, `${way}: it is in the hand`);
          // The press opens the block's bar and panel, so the page is measured once it is in the hand.
          if (i === 1) pages = await size();
          const far = Math.hypot(held[0] - taken[0], held[1] - taken[1]);
          ok(far < 1.5, `${way}, step ${i}: ${far} px from its place in the hand`);
        }
        deepEqual(await size(), pages, `${way}: the page has not grown`);
        if (down) {
          const line = await evaluate(LINE), said = `${way}: ${JSON.stringify(line)}`;
          if (!line) {
            ok(await evaluate(OPEN), `${way}: the place where it lands is in the window`);
            await key('Escape');
            await mouse('mouseReleased', to);
            await evaluate('new Promise((done) => setTimeout(() => done(true), 400))');
            continue;
          }
          ok(line.n === 1 && line.inside, `the line where it lands is in the window, ${said}`);
          equal(line.over, what === 'a picture', `over a picture, and never over words, ${said}`);
          if (!line.over) ok(line.left >= 16 && line.right >= 16, `seen on both sides of the words, ${said}`);
        }
        await key('Escape');
        await mouse('mouseReleased', to);
        await until(() => evaluate(`document.querySelectorAll('[data-held]').length`), (n) => n === 0);
        await evaluate('new Promise((done) => setTimeout(() => done(true), 350))');
      }
      equal(await order(), was);
    });
}

for (const width of [1440, 390]) for (const far of [110, 170]) {
  test(`at ${width} px a narrow text carried ${far} px to the side: ${width === 390 ? 'no line, it stays'
    : 'its upright line is in sight, under its words'}`,
    OPTIONS, async (t) => {
      const { evaluate, mouse, spot, key, paint } = await openPage(t, 7, width, 'light', TEXTS, [10, 15]);
      const from = await spot('b3');
      await mouse('mousePressed', from, 1);
      for (let i = 1; i <= 8; i++) {
        await mouse('mouseMoved', { x: from.x + far * i / 8, y: from.y + i / 4 }, 1);
        await paint();
      }
      const line = await evaluate(`(() => { const lines = [...document.querySelectorAll('[data-landing]')];
        const [line] = lines.filter((el) => el.checkVisibility({ visibilityProperty: true }));
        const sheet = document.querySelector('[data-held] > div > [aria-hidden]').getBoundingClientRect();
        const r = line?.getBoundingClientRect(), over = line?.closest('[data-above]');
        return !r ? null : { over: !!over, upright: r.width === 3, across: r.left - sheet.left, wide: sheet.width,
          up: sheet.top - r.top, down: r.bottom - sheet.bottom }; })()`);
      t.diagnostic(JSON.stringify(line));
      // On a phone a text can't stand aside, so there no line says that it will.
      if (width === 390) equal(line, null);
      else {
        ok(line.upright && !line.over, JSON.stringify(line));
        const beside = line.across <= -3 || line.across >= line.wide;
        ok(beside || (line.up >= 8 && line.down >= 8), `it comes out above and below: ${JSON.stringify(line)}`);
      }
      await key('Escape');
      await mouse('mouseReleased', from);
    });
}
