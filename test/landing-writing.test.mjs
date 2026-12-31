import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { holdBlocks } from '../src/canvas/held-blocks.js';
import { look, startClock } from '../test-support/flight-clock.mjs';
import { quiet, sleep, view } from '../test-support/held-article.mjs';
import { WAYS } from '../test-support/held-saves.mjs';
import { left, LONG, near } from '../test-support/landing-stops.mjs';

/** The least there can be of a page with places: each block 80 px high, under the one before. @param {any} canvas */
function stand(canvas) {
  const { prototype } = view.Element, { getBoundingClientRect } = prototype;
  prototype.getBoundingClientRect = /** @type {any} */ (function rect() {
    const own = this.closest('[data-block-id]'), layer = this.closest('[data-held]');
    const box = (/** @type {number} */ top, high = 80) => ({ left: 100, top, width: 480, height: high, right: 580,
      bottom: top + high });
    if (layer) {
      const down = Number(/, ([-\d.]+)px\)/.exec(layer.style.transform)?.[1] ?? 0);
      return box(down + (own ? parseFloat(own.parentElement.style.top) : 0));
    }
    if (own && canvas.contains(own)) {
      return box(80 * [...canvas.querySelectorAll('[data-block-id]')].indexOf(own));
    }
    return box(0, 0);
  });
  return () => { prototype.getBoundingClientRect = getBoundingClientRect; };
}

const MOMENTS = /** @type {const} */ ({ 'before it lands': -1, 'on the way': 100, 'when it has landed': 250 });
for (const [way, mount] of Object.entries(WAYS)) for (const [when, at] of Object.entries(MOMENTS)) {
  for (const [answer, how] of /** @type {const} */ ([['yes', ''], ['no', '500']])) for (const own of [true, false]) {
    const what = own ? 'the block that is written in' : 'another block';
    test(`${way}: ${what} lands, and the save is answered ${answer} ${when}: the caret and the words stand`,
      async (t) => {
        const page = await mount(t), { editor, box, caret } = page;
        await page.open('h1');
        await page.key('Enter');
        await page.type('One');
        await page.key('Enter');
        await page.type('Two');
        equal(page.waiting(), 1, 'a save is on its way');
        const canvas = editor.querySelector('[data-slot=agility-canvas]'), text = box();
        const node = () => own ? text.closest('[data-block-id]') : canvas.querySelector('[data-block-id=h1]');
        const back = stand(canvas), clock = startClock(), { scrollBy } = view;
        /** @type {unknown[]} */ const scrolls = [];
        t.after(() => { clock.stop(); back(); Object.assign(view, { scrollBy }); });
        Object.assign(view, { scrollBy: (/** @type {unknown} */ by) => { scrolls.push(by); } });
        let words = 'Two';
        const stands = (/** @type {string} */ said) => {
          deepEqual(caret().slice(1), [words, words.length, words.length], said);
          ok(box() === text && text.isConnected, `${said}: the same text`);
        };
        const answers = async () => {
          page.fail(how);
          await page.answer();
          // Whatever it was, a page may be drawn anew after it.
          editor.refreshValues();
          await quiet();
          stands('answered');
        };
        const hold = holdBlocks(canvas, [node()], false);
        hold.follow(0, 40, false);
        if (at < 0) await answers();
        hold.letGo();
        await sleep(40);
        let flies = true;
        for (const ms of [0, 50, 100, 150, 199, 200, 250, 300]) {
          clock.to(ms);
          if (ms === at) { await answers(); flies = false; }
          if (ms === 50) { await page.type('!'); words += '!'; }
          const { offset, clear, papers } = look(clock, node()), on = flies && ms < LONG;
          stands(`${ms} ms`);
          near(offset, [0, on ? 40 * left(ms) : 0], `${ms} ms`);
          deepEqual([clear, papers.length], [on, Number(on)], `${ms} ms: never clear without its paper`);
          for (const paper of papers) {
            near([...paper.offset, paper.opacity], [...offset, 1], `${ms} ms: the paper`);
          }
        }
        deepEqual([clock.flying(), scrolls], [0, []], 'at rest, and the page has not scrolled');
        await page.type('?');
        words += '?';
        stands('and the author writes on');
      });
  }
}
