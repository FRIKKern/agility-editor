// Agility's own page as a sheet to write on, in headless Chrome. On a phone the word that is pressed stands still when
// the tools over it go and when they come back, at the very top of the page and further down, at 100 and 200 % text:
// only Undo and Redo stay. With a mouse the tools are away until they are wanted, and nothing moves as they come; an
// Undo that can be used is always seen. With AGILITY_EVIDENCE_DIR set it saves writing-<what>-….png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const LONG = 'The first boats go out at eight, when the fog still lies on the water. Bring a warm coat.';
const BLOCKS = [{ id: 'title', type: 'heading', level: 1, heading: 'A quiet day on the river' },
  { id: 'lead', type: 'paragraph', text: 'Rent a boat for an hour or a day.' },
  ...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => ({ id, type: 'paragraph', text: LONG })),
].map((block, i) => ({ ...block, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const READY = "document.querySelector('bp-agility')?.readOnly === false", TEXT = '[data-slot=agility-text]';
/** Where a block's words begin, open or not, how far the page is scrolled, and what is seen at the top. */
const SEEN = (/** @type {string} */ id) => `(() => {
  const block = ${query(`[data-block-id=${id}]`)}, text = block.querySelector('${TEXT}') ?? block.firstElementChild;
  const { left, top } = text.getBoundingClientRect();
  const seen = (node) => node.checkVisibility({ opacityProperty: true });
  const undo = ${query('[data-slot=agility-bar] ui-button[aria-label=Undo]')};
  return { words: [left, top], undo: undo.getBoundingClientRect().left, scrolled: scrollY,
    open: !!block.querySelector('${TEXT}'),
    tools: [...document.querySelectorAll('.top button, .top [role=radio], [data-slot=agility-bar] [data-slot=button], '
      + '[data-slot=agility-bar] > [data-slot=segmented-control] [role=radio], [data-slot=agility-view] button')]
      .filter((node) => !node.closest('[data-slot=popover-content]') && seen(node))
      .filter((node) => getComputedStyle(node.closest('[data-slot=agility-view]') ?? node).opacity === '1'
        && getComputedStyle(node.closest('[data-slot=segmented-control]') ?? node).opacity === '1')
      .map((node) => node.textContent.trim()) }; })()`;
const still = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 500))))';
const near = (/** @type {number[]} */ a, /** @type {number[]} */ b) => a.every((n, i) => Math.abs(n - b[i]) < 1);

/** Which block is pressed, and how far the page is scrolled then: at its very top, a little down, so that only some of
 * what goes can be scrolled, and further down. At 200 % text the tools fill the first window, and the title is whole
 * from about 300 px. @type {Record<number, [string, number][]>} */
const PRESSES = { 16: [['title', 0], ['title', 30], ['lead', 0], ['f', 700]],
  32: [['title', 300], ['title', 420], ['lead', 420], ['f', 1700]] };

for (const size of [16, 32]) {
  test(`at 390 px and ${size} px text the pressed word stands still while the tools go and come`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const { view, open, evaluate, send, capture } = await lookTab(t, BLOCKS, process.env.AGILITY_EVIDENCE_DIR);
    await send('Page.setFontSizes', { fontSizes: { standard: size, fixed: size === 32 ? 26 : 13 } });
    await view(390, 'light', 844);
    // A picture scrolls the page to what it is of, and the press after it is where the word stood before.
    const picture = async (/** @type {string} */ name) => {
      const back = await evaluate('scrollY');
      await capture(name, 'body');
      await evaluate(`scrollTo(0, ${back}); ${still}`);
    };
    const tap = async (/** @type {number[]} */ [x, y], times = 1) => {
      for (let clickCount = 1; clickCount <= times; clickCount++) {
        for (const type of ['mousePressed', 'mouseReleased']) {
          await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount });
        }
      }
    };
    for (const [id, down] of PRESSES[size]) {
      const at = `${id} at ${down}`, first = down === PRESSES[size][0][1] && id === 'title';
      await open('/', READY, 'light');
      await evaluate(`scrollTo(0, ${down}); ${still}`);
      const before = await evaluate(SEEN(id));
      ok(before.words[1] > 0 && before.words[1] < 660, `${at}: in the window ${JSON.stringify(before)}`);
      ok(before.tools.length > 3, `${at}: the tools are there ${before.tools}`);
      if (first) await picture(`writing-press-before-${size}`);
      await evaluate(`(() => { window.lab = []; const note = (what) => lab.push([Math.round(performance.now()), what,
        scrollY, ${query('[data-block-id=f]')}.firstElementChild.getBoundingClientRect().top,
        ${query('[data-block-id=f]')}.getBoundingClientRect().height, new Error().stack.split('\\n').slice(3, 7)
          .map((line) => line.replace(/.*\\/src\\//, '').trim()).join(' < ')]);
        for (const [on, name] of [[window, 'scrollBy'], [window, 'scrollTo'], [Element.prototype, 'scrollIntoView'],
          [Element.prototype, 'scrollBy']]) { const was = on[name]; on[name] = function (...all) {
            note(name + ' ' + JSON.stringify(all)); return was.apply(this, all); }; }
        for (const type of ['pointerdown', 'pointerup', 'click', 'dblclick', 'scroll', 'focusin']) {
          document.addEventListener(type, (ev) => note(type + ' ' + ev.target.nodeName), true);
        } return true; })()`);
      await tap([before.words[0] + 24, before.words[1] + 14], 2);
      await until(() => evaluate(SEEN(id)), (now) => now?.open);
      await evaluate(still);
      const writing = await evaluate(SEEN(id));
      if (first) await picture(`writing-press-after-${size}`);
      for (const line of await evaluate('lab')) t.diagnostic(`LAB ${at} ${JSON.stringify(line)}`);
      t.diagnostic(`${at}: ${JSON.stringify([before.words, writing.words, before.scrolled, writing.scrolled])}`);
      ok(near(writing.words, before.words), `${at}: it stands still ${before.words} ${writing.words}`);
      deepEqual(writing.tools, ['Undo', 'Redo'], at);
      equal(writing.undo, before.undo, `${at}: and so does Undo, at the page's edge`);
      for (const type of ['rawKeyDown', 'keyUp']) {
        await send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      }
      await until(() => evaluate(SEEN(id)), (now) => now && !now.open);
      await evaluate(still);
      const after = await evaluate(SEEN(id));
      ok(near(after.words, before.words), `${at}: and when it closes ${before.words} ${after.words}`);
      equal(Math.round(after.scrolled), Math.round(before.scrolled), at);
      deepEqual(after.tools, before.tools, at);
    }
  });
}

test('with a mouse the tools come when they are wanted, and an Undo that can be used is always seen', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { view, open, evaluate, send } = await lookTab(t, BLOCKS, process.env.AGILITY_EVIDENCE_DIR, { mouse: true });
  await view(1440, 'light', 900);
  await open('/', READY, 'light');
  const point = async (/** @type {number} */ y) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y });
    await evaluate(still);
    return evaluate(SEEN('title'));
  };
  const BAR = ['Undo', 'Redo', 'Wide', 'Compact', 'View'];
  const bar = (/** @type {{ tools: string[] }} */ { tools }) => tools.filter((name) => BAR.includes(name));
  const away = await point(600), wanted = await point(70), again = await point(600);
  deepEqual([bar(away), bar(wanted), bar(again)], [[], BAR, []]);
  deepEqual([wanted.words, again.words], [away.words, away.words], 'nothing moves');
  await evaluate(`${query('bp-agility')}.apply({ op: 'patch-block', id: 'lead', set: { text: 'Rent a boat.' } })`);
  await until(() => evaluate(SEEN('title')).then(bar), (names) => names?.includes('Undo'));
  deepEqual(bar(await point(600)), ['Undo', 'Redo'], 'one that can be used shows both');
  await evaluate(`${query('bp-agility')}.focusBlock('lead')`);
  await evaluate(still);
  deepEqual(bar(await evaluate(SEEN('title'))), BAR, 'and with a block chosen all of them');
});
