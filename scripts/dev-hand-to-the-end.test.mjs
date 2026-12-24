// In Chrome with a mouse: a block that is carried stays under the pointer past every end of a page so short that it
// ends inside the window: below its last block, above its first and past its sides. Fluid stops it at its grid. The
// page gets no wider or longer by it, the line where it lands is seen, and Escape brings it home.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { editor, node, openPage, OPTIONS } from '../test-support/held-page.mjs';
import { until } from '../test-support/look-tab.mjs';

for (const width of [1440, 390]) for (const [what, id, more] of [['a picture', 'b5'], ['a text', 'b3'],
  ['a part of the page', 'b3', 'b2']]) {
  test(`at ${width} px ${what} stays under the pointer past every end of the page, and the page is no wider`, OPTIONS,
    async (t) => {
      const me = await openPage(t, 7, width, 'light', ['', ...Array(6).fill('Bring a warm coat.')]);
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
          // Over what is in the hand, or beside the sheet that words lie on.
          ok(await evaluate(`(() => { const line = document.querySelector('[data-landing]');
            const r = line?.getBoundingClientRect();
            const sheets = [...document.querySelectorAll('[data-held] > div > [aria-hidden]')]
              .map((el) => el.getBoundingClientRect());
            return r && r.top >= 0 && r.bottom <= innerHeight && (!!line.closest('[data-above]')
              || [r.left + 2, r.right - 2].every((x) => !sheets.some((o) => x > o.left && x < o.right))); })()`),
          `${way}: the line where it lands is seen`);
        }
        await key('Escape');
        await mouse('mouseReleased', to);
        await until(() => evaluate(`document.querySelectorAll('[data-held]').length`), (n) => n === 0);
        await evaluate('new Promise((done) => setTimeout(() => done(true), 350))');
      }
      equal(await order(), was);
    });
}
