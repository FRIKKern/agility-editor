// The Terminal export says what the Terminal preview says: a video is left out, and an image with an address but no
// alt is "no description" (or "decorative"), so the export's parity check passes for it and the rows agree. Email
// still needs alt.
import { deepEqual, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { buildSurfaceExport } from '../core/surface-export.js';
import { createM1Page } from '../model/m1-page.js';
import { renderTuiFrame } from '../ops/tui-render.js';
import { project } from './tui-project.js';

// The M1 page's own blocks (placed on Web), then the blocks under test.
const page = (/** @type {any[]} */ blocks) => ({ ...createM1Page(), blocks: [...createM1Page().blocks, ...blocks] });
/** Each pane's rows without its border and indent, in order. @param {string} frame */
const rows = (frame) => frame.split('\n').filter((row) => /^[│┃]/u.test(row)).map((row) => row.slice(1, -1).trim());
const intro = { id: 'intro', type: 'paragraph', text: 'The beds are ready for spring.' };
const clip = { id: 'clip', type: 'video', src: 'https://example.test/tour.mp4', alt: 'A walk', caption: 'Garden tour' };
const images = [
  { id: 'beds', type: 'image', src: 'https://example.test/beds.png' },
  { id: 'swirl', type: 'image', src: 'https://example.test/swirl.png', decorative: true },
  { id: 'plot', type: 'image', src: 'https://example.test/plot.png', caption: 'Plot 7 in May' },
];

/** The export's frame rows and the preview's, for the same page at 80 columns. @param {any[]} blocks */
function both(blocks) {
  const { tui, parity } = buildSurfaceExport(page(blocks), { tui: { cols: 80 } });
  deepEqual([parity.tui?.issues, tui.findings], [[], []]);
  const { panes, sectionId } = project(page(blocks), { cols: 80 }, undefined);
  return { exported: rows(tui.frame ?? ''), previewed: rows(renderTuiFrame(panes, { cols: 80, sectionId })), tui };
}

test('the Terminal export leaves a video out, as the Terminal preview does', () => {
  const { exported, previewed, tui } = both([intro, clip, { ...intro, id: 'outro', text: 'See you there.' }]);
  deepEqual(tui.ir?.nodes.map(({ id }) => id).slice(-2), ['intro', 'outro']);
  ok(!exported.some((row) => /figure:|A walk|Garden tour|Video/u.test(row)), exported.join(' | '));
  deepEqual(exported, previewed);
});

test('an image with no alt passes the Terminal export and reads as the preview reads it', () => {
  const { exported, previewed } = both([intro, ...images]);
  deepEqual(exported.filter((row) => row.startsWith('[image:')).slice(1),
    ['[image: no description]', '[image: decorative]', '[image: no description]']);
  ok(exported.includes('Plot 7 in May'), 'a caption is still drawn, below the stand-in');
  deepEqual(exported, previewed);
});

test('an image with no alt still blocks Email, which needs alt, while Terminal draws it with its art', () => {
  const { ok: sent, email, parity, tui } = buildSurfaceExport(page([images[0]]));
  deepEqual([sent, email.html, parity.email?.issues.map(({ code }) => code)], [false, null, ['media-fallback']]);
  deepEqual([parity.tui?.ok, tui.art.map(({ id }) => id).at(-1)], [true, 'beds']);
});

test('a sound with nothing to name is exported as a line that says so', () => {
  const { parity, tui } = buildSurfaceExport(page([intro, { id: 'sound', type: 'audio', caption: '' }]));
  deepEqual(parity.tui?.issues, []);
  match(tui.frame, /Audio: can’t be shown here\./);
});
