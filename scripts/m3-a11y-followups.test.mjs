// Synthetic snapshots and RGB pixels exercise the same assertions as the CDP walk. The actual
// keyboard events, frame scaling, clipping and Chrome's rasterization are covered only by the walk.
import { equal, match, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { walkReadings } from './lib/m3-accessibility.mjs';
import { linkContrast } from './lib/m3-mail-pixels.mjs';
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
  const row = { history, mailPixels: [], mailLinks: [] };
  const log = walkReadings('h1', row);
  match(log, /"Undo":\{[^}]*"above":4/);
  match(log, /"Redo":\{[^}]*"above":17/);
  throws(() => walkReadings('h1', { ...row, history: { Undo: bar } }), /keyboard history/);
  throws(() => walkReadings('head', row), /email pixel samples/);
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
