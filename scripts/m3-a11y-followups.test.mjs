// Synthetic snapshots and RGB pixels exercise the same assertions as the CDP walk. The actual
// keyboard events, frame scaling, clipping and Chrome's rasterization are covered only by the walk.
import { deepEqual, equal, match, rejects, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { corpus, keyOf, summary, walkReadings } from './lib/m3-accessibility.mjs';
import { edgeSamples, linkContrast, mailClip, mailPixels, stableGeometry } from './lib/m3-mail-pixels.mjs';
import { historyChange, historyReading } from './lib/m3-slider.mjs';

const bar = { text: 7, boundary: 3, focus: 3, above: 4, below: 4 };
for (const name of ['Undo', 'Redo']) {
  test('A11Y-1 ' + name + ' requires each contrast and both clearances', { timeout: 1000 }, () => {
    historyReading(name, bar);
    for (const [key, limit] of Object.entries(bar)) {
      for (const value of [limit - 0.001, undefined, Infinity]) {
        throws(() => historyReading(name, { ...bar, [key]: value }), new RegExp(name + ' ' + key));
      }
    }
  });

  test('A11Y-1 ' + name + ' needs the exact document after Enter', { timeout: 1000 }, () => {
    const section = width => ({ blocks: [{ id: 'lead', text: 'Trail' }], layout: { width } });
    const [from, to] = name === 'Undo' ? [8, 1] : [1, 8];
    historyChange(name, section(from), section(to), section(to));
    throws(() => historyChange(name, section(from), section(from), section(to)), /unchanged document/);
    throws(() => historyChange(name, section(from), section(4), section(to)), /wrong document/);
    throws(() => historyChange(name, section(from), section(to), section(from)), /identical history targets/);
    throws(() => historyChange(name, {}, {}, {}), /empty history/);
  });
}

test('A11Y-1 logs separate button readings and rejects missing controls or links', { timeout: 1000 }, () => {
  const history = { Undo: bar, Redo: { ...bar, above: 17 } };
  const label = 'Return to the top';
  const row = { history, mailPixels: [{ label }], mailLinks: [label] };
  const log = walkReadings('h1', row);
  match(log, /"Undo":\{[^}]*"above":4/);
  match(log, /"Redo":\{[^}]*"above":17/);
  throws(() => walkReadings('h1', { ...row, history: { Undo: bar } }), /keyboard history/);
  throws(() => walkReadings('head', row), /email pixel samples/);
  throws(() => walkReadings('h1', { ...row, mailPixels: [] }), /email pixel samples/);
  throws(() => walkReadings('h1', { ...row, mailLinks: [] }), /email link order/);
});

test('A11Y-1 samples every rendered email link in order, including message-top actions', () => {
  const { JSDOM } = createRequire(import.meta.url)('jsdom');
  for (const section of corpus()) {
    const fields = keyOf(section.blocks) === 'rsvp' ? summary : [];
    const context = { doc: {}, schema: { type: 'page', fields } };
    const { html } = inspectSection(section, context, section.blocks);
    match(html, /<table/);
    const { document } = new JSDOM(html).window;
    const mailLinks = [...document.links].map(link => link.textContent);
    const mailPixels = mailLinks.map(label => ({ label }));
    walkReadings(keyOf(section.blocks), { history: { Undo: bar, Redo: bar }, mailPixels, mailLinks });
  }
});

const pixels = level => Array.from({ length: 8 }, () => Array.from({ length: 10 }, () => [level, level, level]));
test('A11Y-1 email pixels isolate link ink from unrelated edges', { timeout: 1000 }, () => {
  const ground = pixels(255);
  ground[0] = pixels(0)[0];
  const ink = structuredClone(ground);
  for (let x = 1; x <= 5; x++) ink[3][x] = [0, 0, 0];
  for (const kind of ['text', 'focus']) {
    equal(linkContrast(kind, ink, ground, 'sample'), 21);
    throws(() => linkContrast(kind, ground, ground, 'sample'), /same screenshot/);
    throws(() => linkContrast(kind, [], [], 'sample'), /missing link pixels/);
    throws(() => linkContrast(kind, structuredClone(ground), ground, 'sample'), /pixel contrast 1 below/);
    const faint = structuredClone(ground);
    faint[3] = pixels(kind === 'text' ? 100 : 160)[3];
    throws(() => linkContrast(kind, faint, ground, 'sample'), /pixel contrast/);
  }
  ink[3][3] = [255, 255, 255];
  ink[6][6] = [0, 0, 0];
  equal(linkContrast('text', ink, ground, 'sample'), 21);
  throws(() => linkContrast('focus', ink, ground, 'sample'), /focus pixel contrast/);
});

test('A11Y-1 waits out mail scroll and subpixel movement before sampling', { timeout: 1000 }, () => {
  const stable = stableGeometry();
  const at = (top, ms) => stable({ top, clip: { y: Math.floor(top) } }, ms);
  equal(at(306, 0), false);
  equal(at(296, 100), false);
  equal(at(296, 200), false);
  equal(at(296, 300), false);
  equal(at(296.5, 400), false);
  equal(at(296.5, 500), false);
  equal(at(296.5, 600), false);
  equal(at(296.5, 700), true);
  equal(stable(null, 800), false);
});

test('A11Y-1 logs all four mail edge cuts from outside in', { timeout: 1000 }, () => {
  const image = Array.from({ length: 26 }, (_, y) => Array.from({ length: 36 }, (_, x) => [x, y, 0]));
  const samples = edgeSamples(image);
  deepEqual(Object.values(samples).map(line => [line[0], line[9]]), [
    ['#120000', '#120900'], ['#230d00', '#1a0d00'], ['#121900', '#121000'], ['#000d00', '#090d00'],
  ]);
  throws(() => edgeSamples([]), /missing mail edge/);
});

// Execute the actual geometry reads on synthetic frame and page objects. Tab reached the right
// link, but its top is at 150px and the pane ends at 120px. A scripted scroll could hide this fault.
test('A11Y-1 rejects an off-screen Tab stop before any scroll or capture', { timeout: 3000 }, async () => {
  const link = {
    matches: selector => selector === ':focus-visible', getAttribute: () => null,
    getBoundingClientRect: () => ({ left: 40, top: 220, right: 160, bottom: 240 }),
  };
  const readFrame = async (_, code) => runInNewContext(code, {
    document: { activeElement: link, links: [link], documentElement: { clientWidth: 600, clientHeight: 800 } },
    getComputedStyle: () => ({ outlineWidth: '3px', outlineOffset: '-4px' }),
  });
  let scrolls = 0, captures = 0, top = 40;
  const pane = {
    clientLeft: 0, clientTop: 0, clientWidth: 300, clientHeight: 80,
    getBoundingClientRect: () => ({ left: 0, top: 40, bottom: 120 }),
    scrollBy(delta) { scrolls++; top -= delta.top; },
  };
  const frame = {
    parentElement: pane, closest: () => pane, offsetWidth: 600,
    getBoundingClientRect: () => ({ left: 0, top, width: 300, right: 300, bottom: top + 400 }),
  };
  const page = {
    document: { activeElement: frame, querySelector: () => frame,
      documentElement: { clientWidth: 320, clientHeight: 600 } },
    innerWidth: 320, innerHeight: 600, devicePixelRatio: 1, scrollX: 0, scrollY: 0,
    getComputedStyle: () => ({ overflowX: 'auto', overflowY: 'auto' }),
    matchMedia: () => ({ matches: false }), requestAnimationFrame: done => done(),
  };
  const tab = {
    evaluate: async code => structuredClone(await runInNewContext(code, page)),
    send() { captures++; throw Error('unexpected screenshot'); },
  };
  await rejects(mailPixels(tab, 0, 'Read', readFrame), /Read clipped mail link or focus ring/);
  deepEqual([scrolls, captures], [0, 0]);
});

test('A11Y-1 requires the entire scaled link and its outside ring inside every visible edge', () => {
  const visible = { left: 10, top: 20, right: 110, bottom: 60 };
  const box = { left: 12.5, top: 22.5, right: 107.5, bottom: 57.5, visible, viewport: [320, 600],
    frameScale: 0.5, deviceScale: 1, scrollX: 0, scrollY: 0 };
  const outside = { width: 3, offset: 2 }, inset = { width: 3, offset: -4 };
  deepEqual(mailClip(box, outside, 'Fit'), { x: 7, y: 17, width: 106, height: 46, scale: 1 });
  for (const [side, delta] of [['left', -0.5], ['top', -0.5], ['right', 0.5], ['bottom', 0.5]]) {
    const near = { ...box, [side]: box[side] + delta };
    throws(() => mailClip(near, outside, 'Ring'), /Ring clipped mail link or focus ring/);
    mailClip(near, inset, 'Inset');
    const clipped = { ...box, [side]: visible[side] + delta };
    throws(() => mailClip(clipped, inset, 'Box'), /Box clipped mail link or focus ring/);
  }
});
