import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { chromeUp, findChrome, profileDir, startChrome } from '../../scripts/lib/chrome.mjs';
import { judge } from '../judge.mjs';
import { FRAMES, measurePage, rgbHex } from './measure.mjs';

const cases = join(import.meta.dirname, '..', 'cases', 'static');
const failed = (bundle) => bundle.laws.filter((l) => l.status === 'fail').map((l) => l.id);

test('rgbHex reads opaque rgb as #rrggbb and keeps any other value for the judge to call incomplete', () => {
  assert.equal(rgbHex('rgb(26, 26, 26)'), '#1a1a1a');
  assert.equal(rgbHex('rgba(255, 255, 255, 1)'), '#ffffff');
  assert.equal(rgbHex('rgba(0, 0, 0, 0.5)'), 'rgba(0, 0, 0, 0.5)');
  assert.equal(rgbHex('color(display-p3 1 0 0)'), 'color(display-p3 1 0 0)');
});

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (set CHROME to a Chrome binary): the CI job with Chrome runs these';

describe('static pages measured in headless Chrome at 320 and 1280 px', { skip }, () => {
  const port = 9300 + (process.pid % 600);
  let pid = null;
  /** @type {Record<string, any>} */
  const snapshots = {};
  before(async () => {
    if (await chromeUp(port)) throw new Error(`port ${port} already has a Chrome: not ours to measure with or stop`);
    pid = await startChrome(port);
    for (const name of ['clean', 'clipped']) {
      snapshots[name] = await measurePage(join(cases, `${name}.html`), { port, now: '2026-12-06T00:00:00Z' });
    }
  });
  after(async () => {
    if (!pid) return;
    try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ } }
    for (let i = 0; i < 50 && await chromeUp(port); i++) await new Promise((r) => setTimeout(r, 100));
    rmSync(profileDir(port), { recursive: true, force: true, maxRetries: 3 });
  });

  test('every block is measured at both widths, in DOM order, with its section, heading and alt', () => {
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

  test('the clean page passes the judge', () => {
    const bundle = judge(snapshots.clean);
    assert.deepEqual(failed(bundle), [], JSON.stringify(snapshots.clean.frames));
    assert.equal(bundle.status, 'pass');
  });

  test('the clipped page fails clipped-text and nothing else', () => {
    const bundle = judge(snapshots.clipped);
    assert.deepEqual(failed(bundle), ['clipped-text'], JSON.stringify(snapshots.clipped.frames));
    const title = snapshots.clipped.frames.phone[320].boxes.find((b) => b.block === 'title');
    assert.ok(title.content_h > title.h, `title content ${title.content_h} in a box ${title.h} tall`);
  });
});
