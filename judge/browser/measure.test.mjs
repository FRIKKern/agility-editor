import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { judge } from '../judge.mjs';
import { FRAMES, measurePage, rgbHex } from './measure.mjs';

const cases = join(import.meta.dirname, '..', 'cases', 'static');
// A synthetic grid page: four columns with a 1rem gap, its two cells padded 1rem, the second spanning three columns.
const GRID = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Grid</title><style>
  body { margin: 0; font: 1rem/1.5 sans-serif; color: #1a1a1a; background: #ffffff; }
  section { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1rem; }
  section > div { padding: 1rem; } section > div + div { grid-column: 2 / 5; } p { margin: 0; }
</style></head><body><section data-section="body">
  <div><p data-block="one">One</p></div><div><p data-block="two">Two</p></div>
</section></body></html>`;
const failed = (bundle) => bundle.laws.filter((l) => l.status === 'fail').map((l) => l.id);

test('rgbHex reads opaque rgb as #rrggbb and keeps any other value for the judge to call incomplete', () => {
  assert.equal(rgbHex('rgb(26, 26, 26)'), '#1a1a1a');
  assert.equal(rgbHex('rgba(255, 255, 255, 1)'), '#ffffff');
  assert.equal(rgbHex('rgba(0, 0, 0, 0.5)'), 'rgba(0, 0, 0, 0.5)');
  assert.equal(rgbHex('color(display-p3 1 0 0)'), 'color(display-p3 1 0 0)');
});

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (set CHROME to a Chrome binary): the CI job with Chrome runs these';

describe('static pages measured in headless Chrome at five widths', { skip }, () => {
  const port = 9300 + (process.pid % 600);
  let pid = null;
  /** @type {Record<string, any>} */
  const snapshots = {};
  before(async (t) => {
    if (await chromeUp(port)) throw new Error(`port ${port} already has a Chrome: not ours to measure with or stop`);
    pid = await startChrome(port, { signal: t.signal });
    for (const name of ['clean', 'clipped']) {
      snapshots[name] = await measurePage(join(cases, `${name}.html`), { port, now: '2026-12-06T00:00:00Z' });
    }
    snapshots.canvas = await measurePage(join(cases, 'clean.html'), { port });
    const dir = await mkdtemp(join(tmpdir(), 'measure-grid-'));
    try {
      await writeFile(join(dir, 'grid.html'), GRID);
      const grid = [{ name: 'desktop', w: 1000, h: 800 }];
      for (const fontPx of [undefined, 32]) {
        snapshots[`grid${fontPx ?? ''}`] = await measurePage(join(dir, 'grid.html'), { port, frames: grid, fontPx });
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  after(() => stopOwnedChrome(port, pid));

  test('a grid section reads its tracks and gap, each block its cell, at the text size asked for', () => {
    for (const [name, px] of /** @type {[string, number][]} */ ([['grid', 16], ['grid32', 32]])) {
      const m = snapshots[name].frames.desktop[1000];
      assert.equal(m.root_px, px, name);
      const { tracks, gap } = m.columns.body;
      assert.equal(gap, px, name);
      assert.equal(tracks.length, 4, name);
      for (const track of tracks) assert.ok(Math.abs(track - (1000 - 3 * px) / 4) < 0.5, `${name}: ${tracks}`);
      const [one, two] = m.boxes;
      assert.ok(Math.abs(one.cell_w - tracks[0]) < 0.5 && Math.abs(one.w - (tracks[0] - 2 * px)) < 0.5, name);
      assert.ok(Math.abs(two.cell_w - (3 * tracks[0] + 2 * gap)) < 0.5, `${name}: ${two.cell_w}`);
    }
    assert.deepEqual(snapshots.clean.frames.desktop[1280].columns, {}, 'a section that is not a grid has no tracks');
  });

  test('every block is measured at five widths, in DOM order, with its section, heading and alt', () => {
    const s = snapshots.clean;
    assert.deepEqual(s.reading_order, ['title', 'cover', 'intro', 'more']);
    assert.deepEqual(s.blocks.find((b) => b.id === 'title'),
      { id: 'title', kind: 'heading', section: 'hero', level: 1, text: 'Spring list' });
    assert.equal(s.blocks.find((b) => b.id === 'cover').alt, 'Six book covers on a table');
    for (const f of FRAMES) {
      const m = s.frames[f.name][f.w];
      assert.deepEqual(m.boxes.map((b) => b.block), s.reading_order, `${f.name} ${f.w}`);
      assert.ok(m.scroll_w <= f.w, `${f.name} ${f.w}: scroll width ${m.scroll_w}`);
      assert.deepEqual(Object.keys(m.sections).sort(), ['body', 'hero']);
    }
    assert.ok(s.colors.some((c) => c.where === 'intro' && c.fg === '#1a1a1a' && c.bg === '#ffffff'),
      JSON.stringify(s.colors));
  });

  test('the clean page passes the judge with a matching second capture', () => {
    const bundle = judge({ ...snapshots.clean, canvas_frames: snapshots.canvas.frames });
    assert.deepEqual(failed(bundle), [], JSON.stringify(snapshots.clean.frames));
    assert.equal(bundle.status, 'pass');
    assert.deepEqual(bundle.diffs, FRAMES.map(({ name, w }) => ({ frame: name, width: w, changed_px: 0 })));
  });

  test('the clipped page fails clipped-text and nothing else', () => {
    const bundle = judge({ ...snapshots.clipped, canvas_frames: snapshots.canvas.frames });
    assert.deepEqual(failed(bundle), ['clipped-text'], JSON.stringify(snapshots.clipped.frames));
    assert.equal(bundle.status, 'fail');
    assert.deepEqual(bundle.diffs, FRAMES.map(({ name, w }) => ({ frame: name, width: w, changed_px: 0 })));
    const title = snapshots.clipped.frames.phone[320].boxes.find((b) => b.block === 'title');
    assert.ok(title.content_h > title.h, `title content ${title.content_h} in a box ${title.h} tall`);
  });
});
