import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { FRAMES } from '../judge/browser/measure.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { pressWhenStill } from '../test-support/chrome-env.mjs';
import { mailBodyIn } from '../test-support/mail-frame.mjs';
import { prove, startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { withoutStop } from '../src/model/short-label.js';

const PORT = 23700 + (process.pid + 700) % 1500;
const SURFACE = (value) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
const UNDO = 'ui-button[aria-label=Undo] [data-slot=button]';
const NO_VALUE = '[Hero: no value yet]';
const ALT = 'A triangle centered on a plain background.', CAPTION = 'A study in simple shapes.';

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

test('a figure bound in the Fill from a field panel shows its placeholder on Web; readers miss it until it has a value',
  { timeout: 120000, skip: !findChrome() }, async (t) => {
    const server = await startDevServer(0);
    equal(await chromeUp(PORT), false);
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally { await stopOwnedChrome(PORT, pid); await server.close(); }
    });
    const api = (path, init) => fetch(new URL(path, server.url), init).then((res) => res.json());
    // The starting page's data: image and section link are outside the email checkpoint; begin from a mail-ready copy.
    const start = await api('/api/draft');
    Object.assign(start.section.blocks[2], { src: '/favicon.svg' });
    Object.assign(start.section.blocks[3], { href: '/guide' });
    equal((await api('/api/draft', { method: 'PUT', body: JSON.stringify(start) })).rev, '2');

    pid = await startTestChrome(t, PORT);
    tab = await openTab(PORT);
    const { send, evaluate, click } = tab;
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    const errors = window.pageErrors = [];
    addEventListener('error', (e) => errors.push(e.message || e.target?.outerHTML), true);
    addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
    console.error = (...args) => { errors.push(args.map(String).join(' ')); };
  ` });
    await send('Emulation.setDeviceMetricsOverride',
      { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false });
    equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    const ready = () => until(() => evaluate(`document.readyState === 'complete'
    && document.querySelector('bp-agility')?.readOnly === false`).catch(() => false), Boolean);
    await ready();

    // What a reader sees for the figure on each surface: the canvas block, the email sheet, the terminal frame.
    const read = {
      web: () => evaluate(`(() => { const fig = document.querySelector('[data-block-id=img] figure');
      const img = fig?.querySelector('img'), frame = fig?.querySelector('[role=img]');
      return fig ? (img ? 'img:' + img.alt + '|' : '')
        + (frame ? 'frame:' + frame.getAttribute('aria-label') + '|' : '')
        + fig.querySelector('figcaption').textContent : ''; })()`),
      // The email's words, with each picture as img:<alt> (the frame draws the picture itself).
      email: () => evaluate(`(() => { const body = ${mailBodyIn()};
        for (const img of body.querySelectorAll('img')) img.replaceWith('img:' + img.alt);
        return body.textContent; })()`),
      tui: () => evaluate(`document.querySelector('#tui-preview pre')?.textContent ?? ''`),
    };
    const choose = async (value) => {
      await evaluate(`document.querySelector(${JSON.stringify(SURFACE(value))}).scrollIntoView({ block: 'nearest' })`);
      await pressWhenStill(tab, SURFACE(value), { name: `the ${value} surface` });
      await until(() => evaluate(`document.querySelector('[data-slot=agility-surface-bar] ui-segmented-control')
      .value`), (surface) => surface === value);
    };
    /** Walks Web, Email and Terminal; returns what each shows once it shows `words` (`readers` on Email and Terminal,
     * which leave out a field with no value). */
    const walk = async (words, readers = words) => {
      const shown = {};
      for (const surface of ['web', 'email', 'tui']) {
        await choose(surface);
        const want = surface === 'web' ? words : readers;
        shown[surface] = await until(read[surface], (value) => value.includes(want));
      }
      return shown;
    };

    const before = await walk(ALT);
    equal(before.web, `img:${ALT}|${CAPTION}`);
    ok(before.email.includes(`img:${ALT}`) && before.tui.includes(`[image: ${ALT}]`));

    // Bind the figure in the Fill from a field panel: select it, name a new image field, Add field and fill this block.
    await choose('web');
    // Back on Web the canvas moves up about 630 px: press the caption once it holds still, and say where a miss went.
    await pressWhenStill(tab, '[data-block-id=img] figcaption', { name: 'the caption' });
    await until(() => evaluate(`document.querySelector('[data-slot=agility-current-binding]')?.innerText ?? ''`),
      (summary) => summary === `${withoutStop(ALT)} — not filled from a field`);
    const enter = async (name, text) => {
      await evaluate(`(() => { const input = document.querySelector('#field-binding input[aria-label="${name}"]');
      input.scrollIntoView({ block: 'center' }); input.focus(); input.select(); })()`);
      await send('Input.insertText', { text });
    };
    await enter('Field name', 'hero');
    await enter('Field title', 'Hero');
    const CREATE = '#field-binding ui-button[aria-label="Add field and fill this block"] [data-slot=button]';
    await until(() => evaluate(`!document.querySelector(${JSON.stringify(CREATE)}).hasAttribute('data-disabled')`),
      Boolean);
    await click(CREATE);
    const bound = await until(() => api('/api/draft'), ({ section }) => section.blocks[2].binding?.field === 'hero');
    deepEqual([bound.section.blocks[2].src, bound.section.blocks[2].caption], ['/favicon.svg', CAPTION],
      'the saved figure keeps its picture and caption');
    await ready();
    // The field takes the picture, so no reader misses it. Terminal also names the field, on a line of its own.
    const filled = await walk(ALT);
    const named = filled.tui.split('\n').filter((line) => line.includes('[field: Hero]'));
    equal(named.length, 1);
    deepEqual({ ...filled, tui: filled.tui.replace(`${named[0]}\n`, '') }, before);
    // The field emptied, as one that never had a picture.
    equal(await evaluate(`(() => { const el = document.querySelector('bp-agility');
      return el.apply({ op: 'field-value', id: 'img', name: 'hero', before: { value: el.values.hero }, after: {} },
        'Emptied Hero'); })()`), true);
    const empty = await until(() => api('/api/draft'), ({ values }) => values && !values.hero);
    await ready();
    const shown = await walk(NO_VALUE, 'Return to the top');
    equal(shown.web, `frame:${NO_VALUE}|${CAPTION}`, 'Web: the placeholder frame where the image was, its caption');
    for (const reader of [shown.email, shown.tui]) {
      ok(!/no value yet|\[field|\[figure|Image:|img:|triangle/.test(reader) && !reader.includes(CAPTION), reader);
    }
    ok(shown.email.includes('Start with a shape') && shown.tui.includes('Start with a shape'), 'the rest stays');
    deepEqual(await evaluate(`[...document.querySelectorAll('#mail-preview [role=status]:not(:empty)')]
    .map((note) => note.textContent)`), ['Email preview ready.'], 'the email preview builds the bound page');

    // The empty frame: an image named by the placeholder, a box the width of the figure, the caption below it.
    await choose('web');
    const box = await evaluate(`(() => { const fig = document.querySelector('[data-block-id=img] figure');
      const [frame, cap] = [fig.querySelector('[role=img]'), fig.querySelector('figcaption')].map((node) =>
        node.getBoundingClientRect());
      return { width: Math.round(frame.width), height: Math.round(frame.height), figure: Math.round(
        fig.getBoundingClientRect().width), below: cap.top >= frame.bottom,
        border: getComputedStyle(fig.querySelector('[role=img]')).borderTopStyle }; })()`);
    deepEqual([box.width, box.below, box.border], [box.figure, true, 'dashed'], JSON.stringify(box));
    ok(Math.abs(box.height - box.width / 2) <= 2, `a 2:1 frame: ${JSON.stringify(box)}`);
    const { nodes } = await send('Accessibility.getFullAXTree');
    const images = nodes.filter((node) => ['image', 'img'].includes(node.role?.value) && !node.ignored)
      .map((node) => node.name?.value);
    ok(images.includes(NO_VALUE), `the frame is an image named by the placeholder: ${JSON.stringify(images)}`);
    ok(!images.includes(ALT), 'no image is named by the stored alt');
    const live = await fetch(new URL('/live', server.url)).then((res) => res.text());
    ok(live.includes('<div data-slot="agility-block"></div>'), 'the live page leaves an empty cell for it');
    ok(!/<img\b|<figure|no value yet/.test(live) && !live.includes(CAPTION), 'and draws none of it');

    // The canvas, without what readers miss, and the live page agree when measured in the published grid.
    const origin = new URL(server.url).origin;
    const { bundle } = await prove(origin, empty, [FRAMES[0], FRAMES[3]], PORT);
    deepEqual(bundle.diffs.map(({ width, changed_px }) => [width, changed_px]), [[320, 0], [1280, 0]]);
    deepEqual(bundle.reading_order, ['h1', 'p1', 'a1']);

    // Undo gives the field its picture back, and the next one unbinds: all three surfaces show the figure again.
    await choose('web');
    await pressWhenStill(tab, UNDO, { name: 'Undo' });
    await until(() => api('/api/draft'), ({ values }) => values?.hero);
    await ready();
    await pressWhenStill(tab, UNDO, { name: 'Undo' });
    await until(() => api('/api/draft'), ({ section }) => section.blocks[2].binding === undefined);
    await ready();
    deepEqual(await walk(ALT), before);
    deepEqual(await evaluate('pageErrors'), []);
  });
