// In Chrome: every sentence the note can say (test-support/note-sentences.mjs), in the room it has at 1440 and 390 px,
// with text at 100 and 200 %, by mouse and by touch. Only names, whole sentences and advice give way, and never what
// happened. By touch, advice about keys isn't shown. A screen reader gets all of it.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query } from '../test-support/look-tab.mjs';
import { sentences } from '../test-support/note-sentences.mjs';
import { findChrome } from './lib/chrome.mjs';
import { startPage } from './lib/start-page.mjs';

const page = startPage(), { wide, compact } = page.layout.frames;
const blocks = page.blocks.map(b => ({ ...b, wide: wide.places[b.id].area, compact: compact.places[b.id].area }));
const editor = query('bp-agility'), canvas = '[data-slot=agility-canvas]', NOTE = '[data-slot=agility-key-note]';

for (const [width, size, touch] of /** @type {const} */ ([[1440, 16, false], [390, 16, false], [390, 16, true],
  [390, 32, false], [390, 32, true]])) {
  test(`every sentence at ${width} px, ${size} px text${touch ? ', by touch' : ''}: only names and advice give way`, {
    timeout: 120000, skip: !findChrome(),
  }, async t => {
    const tab = await lookTab(t, blocks, undefined, { mouse: !touch }), { view, open, evaluate, send } = tab;
    await send('Page.setFontSizes', { fontSizes: { standard: size, fixed: size === 32 ? 26 : 13 } });
    await view(width, 'light', width === 390 ? 844 : 900);
    await open('/', `${editor}?.readOnly === false && !!${editor}.section`, 'light');
    equal(await evaluate("matchMedia('(hover: none)').matches"), touch);
    const list = sentences(startPage(), touch);
    const seen = await evaluate(`(async () => {
      const { sayKey } = await import('/src/element/key-note.js'), canvas = ${query(canvas)}, note = ${query(NOTE)};
      const free = parseFloat(getComputedStyle(${query('[data-slot=agility-said]')}).minHeight);
      return ${JSON.stringify(list.map(({ text, how }) => ({ text, how })))}.map(({ text, how }) => {
        sayKey(canvas, text, how);
        return { shown: note.dataset.said ?? note.textContent, whole: note.textContent, free,
          drawn: note.scrollWidth <= note.clientWidth, height: note.offsetHeight,
          bar: ${query('[data-slot=agility-bar]')}.offsetHeight };
      });
    })()`);
    const bare = text => text.replace(/“[^”]*”/g, '“”'), more = [], wrong = [];
    const must = (right, why) => { if (!right) wrong.push(why); };
    seen.forEach(({ shown, whole, free, drawn, height }, i) => {
      const { text, how, keeps, lines } = list[i];
      equal(whole, text, 'a screen reader gets it all');
      must(drawn, 'nothing runs out at the side: ' + shown);
      must(keeps.test(shown), `what happened is there: ${shown}`);
      // By touch, advice about keys alone isn't shown.
      must((touch && how?.keys && !how.short && !shown)
        || [text, how?.shown, how?.short].map(words => bare(words || text)).includes(bare(shown)),
        `cut in the middle: ${shown}`);
      if (touch && how?.keys && how.short) must(!/\b(Alt|Ctrl|Esc|Shift|Space)\b/.test(shown), shown);
      if (height <= free + 1) return;
      more.push(shown);
      must(lines, `takes more lines than are free: ${shown}`);
    });
    deepEqual(wrong, []);
    t.diagnostic(`${list.length} sentences, ${more.length} on more lines: ${JSON.stringify(more)}`);
    // Beside the buttons there is room for two lines, with the bar as high as it was.
    if (width === 1440) deepEqual([...new Set(seen.map(({ bar }) => bar))].length, 1);
  });
}
