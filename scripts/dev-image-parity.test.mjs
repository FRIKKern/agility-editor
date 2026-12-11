import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { crc32, deflateSync } from 'node:zlib';
import { FRAMES } from '../judge/browser/measure.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { REFUSED, UNLOADED, UNSHOWN } from '../src/canvas/figure.js';
import { prove, startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const WIDTHS = [375, 1280];
const NO_VALUE = '[hero: no value yet]';

/** A synthetic w×h PNG in three solid bands along its long side, as a base64 data URL. */
function bands(w, h) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w);
  header.writeUInt32BE(h, 4);
  header.set([8, 2], 8);
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const band = Math.floor((w > h ? x / w : y / h) * 3);
      rows.set([[200, 40, 40], [40, 160, 40], [40, 40, 200]][band], y * (w * 3 + 1) + 1 + x * 3);
    }
  }
  const png = [Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))];
  return `data:image/png;base64,${Buffer.concat(png).toString('base64')}`;
}

const SVG = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" '
  + 'height="40"><rect width="40" height="40" fill="orange"/></svg>').toString('base64')}`;
// id, block fields, wide area, compact area, focal. Every case sits in its own placed grid area.
/** @type {[string, Record<string, unknown>, number[], number[], number[]?][]} */
const CASES = [
  ['rel', { src: '/favicon.svg', alt: 'Root-relative icon', caption: 'Root path' }, [10, 2, 14, 8], [14, 1, 18, 5]],
  ['missing', { src: '/missing.png', alt: 'Missing picture', caption: 'Missing' }, [10, 9, 14, 15], [14, 5, 18, 9]],
  ['wide', { src: bands(600, 60), alt: 'Wide bands', caption: 'Wide, focal left' }, [10, 16, 13, 24], [18, 1, 21, 9],
    [0, 0.5]],
  ['tall', { src: bands(60, 600), alt: 'Tall bands', caption: 'Tall, focal bottom' }, [14, 2, 18, 6], [21, 1, 25, 5],
    [0.5, 1]],
  ['plain', { src: bands(300, 200), alt: '', decorative: true }, [14, 7, 17, 13], [21, 5, 25, 9]],
  ['empty', { alt: 'Nothing yet', caption: 'No source' }, [14, 14, 17, 20], [25, 1, 28, 5]],
  ['bare', { src: 'favicon.svg', alt: 'Bare relative path', caption: 'Bare relative path' }, [18, 2, 21, 8],
    [25, 5, 28, 9]],
  ['vector', { src: SVG, alt: 'Orange square', caption: 'SVG data URL' }, [18, 9, 21, 15], [28, 1, 31, 5]],
  ['spaced', { src: ' /favicon.svg ', alt: 'Padded path', caption: 'Padded path' }, [18, 16, 21, 22], [31, 1, 34, 9]],
  ['bound', { binding: { field: 'hero' }, caption: 'Bound without a value' }, [21, 2, 24, 8], [34, 1, 38, 5]],
];

/** What a reader sees of each figure: its image (src, alt, focal) or none, and its caption. */
const FIGURES = `((cards) => Object.fromEntries(cards.map(([id, card]) => {
  const img = card?.querySelector('figure > img');
  const cap = card?.querySelector('figure > figcaption');
  const style = img && getComputedStyle(img);
  const tone = (el) => el && [getComputedStyle(el).color, getComputedStyle(el).backgroundColor].join(' / ');
  return [id, card && { img: img && { src: img.getAttribute('src').slice(0, 40), alt: img.alt,
    broken: !img.naturalWidth, focal: style.objectPosition, fit: style.objectFit, ratio: style.aspectRatio },
  caption: cap?.textContent, tone: tone(cap) }];
})))`;

/** The name, text and computed appearance of each placeholder frame. */
const PLACEHOLDERS = `((cards) => Object.fromEntries(cards.map(([id, card]) => {
  const frame = card?.querySelector('figure > [role=img]');
  if (!frame) return [id, null];
  const style = getComputedStyle(frame);
  return [id, [frame.getAttribute('aria-label'), frame.textContent, style.borderTopStyle,
    style.padding, style.textAlign]];
})))`;

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

test('the canvas and the live page show the same images at 375 and 1280, light and dark; a refused one is a frame',
  { timeout: 120000, skip: !findChrome() }, async (t) => {
  const server = await startDevServer(0);
  const port = await freePort();
  equal(await chromeUp(port), false);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  const api = (path, init) => fetch(new URL(path, server.url), init).then((res) => res.json());
  const draft = await api('/api/draft');
  const { blocks, layout: { frames } } = draft.section;
  for (const [id, fields, wide, compact, focal] of CASES) {
    blocks.push({ type: 'figure', id, label: id, ...fields });
    frames.wide.places[id] = { area: wide, ...(focal && { focal }) };
    frames.compact.places[id] = { area: compact, ...(focal && { focal }) };
  }
  frames.compact.places.plain.focal = [0.5, 0.25];
  const saved = await api('/api/draft', { method: 'PUT', body: JSON.stringify(draft) });
  equal(saved.rev, '2', saved.error);
  pid = await startTestChrome(t, port);

  // Measure the canvas content in the published grid at both widths.
  const sizes = WIDTHS.map((w) => ({ ...FRAMES.findLast((frame) => frame.w <= w), w }));
  const { origin } = new URL(server.url);
  const { bundle } = await prove(origin, saved, sizes, port);
  const drift = bundle.diffs.map(({ width, changed_px }) => [width, changed_px]);
  t.diagnostic(`changed_px by width: ${JSON.stringify(drift)}`);
  deepEqual(drift, WIDTHS.map((width) => [width, 0]));

  const different = structuredClone(saved);
  different.section.blocks[0].heading = 'Welcome back';
  const { bundle: mismatched } = await prove(origin, different, sizes, port);
  deepEqual(mismatched.diffs, [], 'different heading words leave the proof incomplete');

  // What a reader sees: the same image, alt, focal and caption, in the same colours, in both schemes.
  tab = await openTab(port);
  const { send, evaluate } = tab;
  const ids = ['img', ...CASES.map(([id]) => id)];
  const open = async (path, ready) => {
    const url = new URL(path, server.url).href;
    equal((await send('Page.navigate', { url })).errorText, undefined);
    await until(() => evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'
      && ${ready}`).catch(() => false), Boolean);
  };
  for (const width of WIDTHS) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1400, deviceScaleFactor: 1, mobile: false });
    for (const scheme of ['light', 'dark']) {
      await open('/', `!!document.querySelector('bp-agility [data-block-id=spaced]')`);
      const canvas = await evaluate(`(async () => {
        const el = document.querySelector('bp-agility');
        el.scheme = ${JSON.stringify(scheme)};
        el.frame = ${JSON.stringify(width < 768 ? 'compact' : 'wide')};
        await Promise.all([...el.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
        const cards = ${JSON.stringify(ids)}.map((id) => [id, el.querySelector('[data-block-id="' + id + '"]')]);
        return { figures: ${FIGURES}(cards), placeholders: ${PLACEHOLDERS}(cards) };
      })()`);
      if (width === 1280 && scheme === 'light') {
        const { nodes } = await send('Accessibility.getFullAXTree');
        const named = nodes.filter((node) => ['image', 'img'].includes(node.role?.value) && !node.ignored
          && node.name?.value === REFUSED);
        equal(named.length, 2, 'Chrome names each refused image slot by the reason');
      }
      await open('/live', 'true');
      const live = await evaluate(`(async () => {
        document.documentElement.dataset.colorScheme = ${JSON.stringify(scheme)};
        await Promise.all([...document.images].map((img) => img.decode().catch(() => {})));
        const cards = ${JSON.stringify(ids)}.map((id) => [id,
          document.querySelector('[data-block="' + id + '"]')?.closest('[data-slot=agility-block]')]);
        return { figures: ${FIGURES}(cards), placeholders: ${PLACEHOLDERS}(cards) };
      })()`);
      // Readers miss the empty and the bound figure: only the canvas shows them, as frames that say why.
      const seen = Object.fromEntries(Object.entries(canvas.figures)
        .filter(([id]) => !['empty', 'bound'].includes(id)));
      deepEqual(seen, live.figures, `${width}px ${scheme}`);
      const { fit, ratio, focal } = live.figures.plain.img;
      deepEqual([fit, ratio, focal], width < 768 ? ['cover', '2 / 1', '50% 25%'] : ['fill', 'auto', '50% 50%']);
      const shape = await evaluate(`(() => {
        const img = document.querySelector('[data-block=plain]');
        const { width, height } = img.getBoundingClientRect();
        return { width, height, naturalRatio: img.naturalWidth / img.naturalHeight };
      })()`);
      const expectedRatio = width < 768 ? 2 : shape.naturalRatio;
      ok(Math.abs(shape.height - shape.width / expectedRatio) < 1, `${width}px: ${JSON.stringify(shape)}`);
      const shown = (/** @type {Record<string, unknown>} */ frames) =>
        Object.entries(frames).filter(([, frame]) => frame);
      const frame = (words) => [words, words, 'dashed', '4px', 'center'];
      const empty = ['empty', frame('Nothing yet')];
      const bound = ['bound', frame(NO_VALUE)];
      // A picture that doesn't load: the canvas says so in the frame; its image stays, hidden.
      deepEqual(shown(canvas.placeholders), [['missing', frame(UNLOADED)], empty, ['bare', frame(REFUSED)],
        ['vector', frame(REFUSED)], bound]);
      // A refused source: the live page draws the frame too, saying the picture can't be shown, then its alt text.
      deepEqual(shown(live.placeholders), [['bare', frame(`${UNSHOWN} Bare relative path`)],
        ['vector', frame(`${UNSHOWN} Orange square`)]]);
      deepEqual(['bare', 'vector'].map((id) => live.figures[id].img), [null, null],
        'the live page drops unsafe sources');
      ok(['img', 'rel', 'wide'].every((id) => canvas.figures[id].img), 'safe sources still draw on both surfaces');
    }
  }
});
