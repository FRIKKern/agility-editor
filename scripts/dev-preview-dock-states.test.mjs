// The docked Email and Terminal previews in their three hard states, at 390 and 1440, light and dark. An empty page
// says there is nothing to preview yet and how to start, with no frame. A preview that can't be built says so in the
// error style, with what to do and no error text. A preview taller than its box shows "More below ↓" under it, 4.5:1
// or better, over no control and never under the inspector sheet, until it is scrolled to its end.
// Set AGILITY_DOCK_EVIDENCE to a folder to keep screenshots.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, PAINT, waiter } from './lib/keyboard-journey.mjs';
import { MORE } from '../src/chrome/preview-dock.js';
import { FAILED_NEXT, NO_BLOCKS } from '../src/chrome/preview-region.js';
import { openEditor } from '../test-support/dev-editor-tab.mjs';

const EVIDENCE = process.env.AGILITY_DOCK_EVIDENCE;
const SURFACE = (/** @type {string} */ value) =>
  `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
const empty = (/** @type {any} */ section) => {
  section.blocks = [];
  for (const frame of Object.values(section.layout.frames)) if (frame.places) frame.places = {};
};
// Planted in the open page, then a save: the region can't copy the saved page, so the preview can't be built.
// Only preview-region.js's copy fails.
const FAULT = `{ const copy = globalThis.structuredClone;
  globalThis.structuredClone = (value, ...rest) => {
    if (new Error().stack.includes('preview-region.js')) throw new TypeError('rows[3] is undefined');
    return copy(value, ...rest);
  }; }`;

// The open preview: its note, the note's colour against the page, whether a frame or panel shows, and the cue under it
// with its contrast, whether it is on top, whether it overlaps a control, the focus or the inspector sheet.
const STATE = `(() => {
  const ink = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgb = (color) => { ink.clearRect(0, 0, 1, 1); ink.fillStyle = color; ink.fillRect(0, 0, 1, 1);
    return [...ink.getImageData(0, 0, 1, 1).data]; };
  const back = (node) => { for (let n = node; n; n = n.parentElement) {
    const color = getComputedStyle(n).backgroundColor; if (rgb(color)[3] === 255) return color; }
    return getComputedStyle(document.documentElement).backgroundColor; };
  const lum = (color) => rgb(color).slice(0, 3).map((v) => v / 255)
    .map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (node) => { const [a, b] = [lum(getComputedStyle(node).color), lum(back(node))].sort((x, y) => y - x);
    return Math.round((a + 0.05) / (b + 0.05) * 100) / 100; };
  const region = [...document.querySelectorAll('#mail-preview, #tui-preview')].find((r) => !r.hidden);
  const note = region.querySelector(':scope > [role=status]');
  const shown = (node) => !!node?.checkVisibility() && node.getBoundingClientRect().height > 0;
  const frames = [...region.querySelectorAll('iframe, pre, [data-slot=agility-mail-sheet]')].filter(shown);
  const more = region.nextElementSibling, box = more.getBoundingClientRect();
  // Half a pixel either way is rounding, not a cover; a part the box clips to nothing is not drawn.
  const over = (r) => r.width > 0 && r.height > 0.5 && r.left < box.right && r.right > box.left
    && r.top < box.bottom - 0.5 && r.bottom > box.top + 0.5;
  // What scrolls in the preview's box is drawn only inside that box.
  const seenPart = (node) => { const r = node.getBoundingClientRect(); if (!region.contains(node)) return r;
    const b = region.getBoundingClientRect();
    return DOMRect.fromRect({ x: r.left, y: r.top, width: r.width,
      height: Math.max(0, Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top)) }); };
  const controls = [...document.querySelectorAll('button, a[href], input, select, textarea, [tabindex], [role]')]
    .filter((node) => node !== more && shown(node) && !node.contains(more) && over(seenPart(node)));
  const sheet = document.querySelector('.inspector').getBoundingClientRect();
  const pinned = getComputedStyle(document.querySelector('.inspector')).position === 'sticky' && sheet.height > 0;
  const hit = document.elementFromPoint(box.right - 4, (box.top + box.bottom) / 2);
  return { id: region.id, note: note.textContent, danger: note.style.color === 'var(--bark-danger-text)',
    noteRatio: note.textContent ? ratio(note) : 0, frames: frames.length,
    more: { text: more.textContent, aria: more.getAttribute('aria-hidden'), seen: shown(more)
      && getComputedStyle(more).visibility === 'visible', ratio: ratio(more), onTop: more.contains(hit),
    controls: controls.map((node) => [node.localName, node.getAttribute('data-slot') ?? node.className,
      Math.round(seenPart(node).top), Math.round(seenPart(node).bottom), Math.round(box.top)].join(' ')),
    focus: over(seenPart(document.activeElement)),
    pinned, underSheet: pinned && box.bottom > sheet.top + 0.5 },
    overflow: region.scrollHeight - region.clientHeight };
})()`;

for (const [width, height] of [[390, 844], [1440, 900]]) {
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    /** @param {import("node:test").TestContext} t @param {(section: any) => void} [edit] */
    const open = async (t, edit) => {
      const tab = await openEditor(t, width, scheme, edit, EVIDENCE);
      await tab.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      const wait = waiter(tab.evaluate);
      /** @param {string} value */
      const choose = async (value) => {
        await tab.evaluate(`document.querySelector('${SURFACE(value)}').click()`);
        await wait(`!document.getElementById('${value === 'tui' ? 'tui' : 'mail'}-preview').hidden`);
        await tab.evaluate(PAINT);
        await tab.evaluate(PAINT);
      };
      return { ...tab, choose, wait };
    };

    test(`an empty page's preview says there is nothing yet and how to start, ${width} ${scheme}`, {
      skip: !findChrome(), timeout: 90000,
    }, async (t) => {
      const { choose, evaluate, shot } = await open(t, empty);
      for (const value of ['email', 'tui']) {
        await choose(value);
        const state = await evaluate(STATE);
        // The cue shows only where the words and Differences from Web are taller than the box.
        deepEqual([state.note, state.danger, state.frames, state.more.seen], [NO_BLOCKS, false, 0, state.overflow > 1],
          `${value}: words, not an error, no frame`);
        const words = await evaluate(`document.querySelector('main').innerText`);
        ok(!words.includes('expected a section'), `${value}: no renderer words`);
        ok(state.noteRatio >= 4.5, `${value}: the words read at ${state.noteRatio}:1`);
        await shot(`dock-empty-${value}`);
      }
    });

    test(`a preview that can't be built says so as an error, with what to do, ${width} ${scheme}`, {
      skip: !findChrome(), timeout: 90000,
    }, async (t) => {
      const { choose, evaluate, shot, wait } = await open(t);
      await evaluate(FAULT);
      await choose('email');
      ok(await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Welcome back' } })`));
      await wait(`document.querySelector('#mail-preview > [role=status]').textContent.startsWith('Could not')`);
      for (const [value, name] of [['email', 'email'], ['tui', 'terminal']]) {
        await choose(value);
        const state = await evaluate(STATE);
        deepEqual([state.note, state.danger, state.frames, state.more.seen],
          [`Could not build the ${name} preview for the saved page. ${FAILED_NEXT}`, true, 0, state.overflow > 1],
          value);
        ok(state.noteRatio >= 4.5, `${value}: the error reads at ${state.noteRatio}:1`);
        ok(!(await evaluate(`document.querySelector('main').innerText`)).includes('rows[3]'), 'no error text');
        await shot(`dock-error-${value}`);
      }
    });

    test(`a preview taller than its box says "More below" until scrolled to its end, ${width} ${scheme}`, {
      skip: !findChrome(), timeout: 90000,
    }, async (t) => {
      const { choose, evaluate, shot } = await open(t);
      // With a block selected, below 1820 px the inspector is a sheet over the window's bottom.
      equal(await evaluate(`document.querySelector('bp-agility').focusBlock('h1')`), true);
      for (const value of ['email', 'tui']) {
        await choose(value);
        await evaluate(`document.getElementById('${value === 'tui' ? 'tui' : 'mail'}-preview').scrollTop = 0`);
        await evaluate(`window.scrollTo(0, 0)`);
        await evaluate(PAINT);
        const state = await evaluate(STATE);
        ok(state.overflow > 1, `${value}: the preview is taller than its box`);
        const said = `${value}: ${state.more.ratio}:1`;
        deepEqual({ ...state.more, ratio: state.more.ratio >= 4.5 }, { text: MORE, aria: 'true', seen: true,
          ratio: true, onTop: true, controls: [], focus: false, pinned: true, underSheet: false }, said);
        await shot(`dock-more-${value}`);
        await evaluate(`(() => { const r = document.getElementById('${state.id}'); r.scrollTop = r.scrollHeight; })()`);
        await evaluate(PAINT);
        await evaluate(PAINT);
        equal((await evaluate(STATE)).more.seen, false, `${value}: scrolled to the end, the cue hides`);
        await shot(`dock-end-${value}`);
      }
    });
  }
}

// At 200 % text on a phone the header alone ends below the sheet's top (62 % of the window). The preview still gets a
// cap, so it scrolls in its box instead of growing to its whole content (4298 px at 390 before).
test('at 390 and 320 with 200 % text, the docked preview still has a height cap', {
  skip: !findChrome(), timeout: 90000,
}, async (t) => {
  const { evaluate, send, ready } = await openEditor(t, 390, 'light', undefined, EVIDENCE);
  await send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
  const wait = waiter(evaluate);
  for (const [width, height] of [[390, 844], [320, 568]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    // A page that starts at this size and text: a cap set earlier would stay, as a browser ignores a negative one.
    await evaluate('window.agilityBefore = true');
    await send('Page.reload', {});
    await wait('!window.agilityBefore && document.readyState === "complete"');
    await ready();
    for (const [value, id] of [['email', 'mail-preview'], ['tui', 'tui-preview']]) {
      await evaluate(`document.querySelector('${SURFACE(value)}').click()`);
      await wait(`!document.getElementById('${id}').hidden`);
      await evaluate(PAINT);
      await evaluate(PAINT);
      const box = await evaluate(`(() => {
        const region = document.getElementById('${id}'), cap = parseFloat(region.style.maxHeight);
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        return { cap: cap >= 8 * rem, fits: region.getBoundingClientRect().height <= cap + 1,
          scrolls: region.scrollHeight > region.clientHeight };
      })()`);
      deepEqual(box, { cap: true, fits: true, scrolls: true }, `${width} ${value}`);
    }
  }
});
