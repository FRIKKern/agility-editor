// A page with quotes side by side passes Check page. The check compares its own copy of the canvas with the page
// readers get, to 1 px at five widths, so a quote that gives up its air on only one of the two is found there.
// Side by side, side by side below a quote, overlapping below a quote, and side by side on the phone alone. On the
// readers' page two quotes in a row start level, also the first one, which has a quote above it.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { prove } from './dev.mjs';
import { findChrome } from './lib/chrome.mjs';

const quote = (/** @type {string} */ id, /** @type {number[]} */ wide, /** @type {number[]} */ compact) =>
  ({ id, type: 'quote', text: 'It was still dark.', attribution: 'A reader', wide, compact });
const TITLE = { id: 'title', type: 'heading', level: 1, heading: 'At the shore', wide: [1, 5, 2, 21],
  compact: [1, 1, 2, 9] };
/** @type {Record<string, { quotes: any[], mark: string, level: number[] }>} the widths where a and b start level */
const PAGES = {
  stacked: { mark: '', level: [], quotes: [quote('a', [2, 5, 3, 21], [2, 1, 3, 9]),
    quote('b', [3, 5, 4, 21], [3, 1, 4, 9])] },
  'side by side': { mark: 'columns', level: [1440], quotes: [quote('a', [2, 5, 3, 13], [2, 1, 3, 9]),
    quote('b', [2, 13, 3, 21], [3, 1, 4, 9])] },
  'side by side below a quote': { mark: 'columns', level: [1440], quotes: [
    quote('top', [2, 5, 3, 21], [2, 1, 3, 9]), quote('a', [3, 5, 4, 13], [3, 1, 4, 9]),
    quote('b', [3, 13, 4, 21], [4, 1, 5, 9])] },
  'overlapping below a quote': { mark: 'columns', level: [1440], quotes: [
    quote('top', [2, 5, 3, 21], [2, 1, 3, 9]), quote('a', [3, 5, 4, 15], [3, 1, 4, 9]),
    quote('b', [3, 10, 4, 21], [4, 1, 5, 9])] },
  'side by side on the phone': { mark: 'columns', level: [390], quotes: [
    quote('a', [2, 5, 3, 21], [2, 1, 3, 5]), quote('b', [3, 5, 4, 21], [2, 5, 3, 9])] },
};

for (const [name, { quotes, mark, level }] of Object.entries(PAGES)) {
  test(`quotes ${name}: Check page's copy and the readers' page agree`, {
    timeout: 180000, skip: !findChrome(),
  }, async (t) => {
    /** @type {any} */ let said;
    const check = async (/** @type {string} */ origin, /** @type {any} */ draft, /** @type {any} */ frames,
      /** @type {number} */ port) => (said = await prove(origin, draft, frames, port));
    const { view, open, evaluate, click, capture } = await lookTab(t, [TITLE, ...quotes],
      process.env.AGILITY_EVIDENCE_DIR, { prove: check });
    await view(1440, 'light');
    await open('/', "document.querySelector('bp-agility')?.readOnly === false", 'light');
    await until(() => evaluate(`!${query('#check')}.hasAttribute('disabled')`), Boolean);
    await click('#check [data-slot=button]');
    for (let i = 0; i < 1200 && !said; i++) await pause(100);
    ok(said, 'the check ends');
    const { diffs } = said.bundle;
    deepEqual(diffs.map((/** @type {any} */ { width }) => width).sort((a, b) => a - b), [320, 480, 768, 1280, 1440]);
    deepEqual(diffs.filter((/** @type {any} */ { changed_px: px }) => px > 1), [], 'the same to 1 px');

    for (const width of [1440, 390]) {
      await view(width, 'light');
      await open('/live', `!!${query('[data-block=b]')}`, 'light');
      const at = await evaluate(`(async () => { await document.fonts.ready;
        const box = (id) => document.querySelector('[data-block=' + id + ']').getBoundingClientRect();
        return { mark: ${query('[data-section]')}.dataset.article, a: box('a').top, end: box('a').bottom,
          b: box('b').top }; })()`);
      await capture(`check-${name.replaceAll(' ', '-')}-${width}`, '[data-section]');
      equal(at.mark, mark);
      if (level.includes(width)) ok(Math.abs(at.a - at.b) < 0.5, `${width}: ${at.b - at.a} px apart`);
      // Under each other: 32 px on a page in one column, as in every article, and 48 px where quotes keep their air.
      else ok(Math.abs(at.b - at.end - (mark ? 48 : 32)) < 1, `${width}: ${at.b - at.end} px between them`);
    }
  });
}
