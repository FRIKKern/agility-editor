import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { journeyTab } from '../test-support/journey-tab.mjs';
import { previewWidth, renderers, resize, show } from '../test-support/published-reader.mjs';
import { kinds, matrix, measureKinds, narrow, ordinary } from '../test-support/type-matrix.mjs';
import { WIDTHS } from '../feel/checks/type.mjs';

test('TYPE-1 measures every registered kind on all readers and the editor canvas', { timeout: 240000 }, async (t) => {
  const tab = await journeyTab(t);
  deepEqual(renderers, ['/live', 'standalone', 'site', 'canvas']);
  const issues = [];
  for (const text of [ordinary, narrow]) {
    const { section, expected } = matrix(text);
    const label = text === ordinary ? 'prose' : 'slim';
    const live = new Map();
    for (const renderer of renderers) {
      await show(tab, renderer, section, 16, 1440);
      for (const width of WIDTHS.toReversed()) {
        await resize(tab, width);
        if (renderer === 'canvas') await previewWidth(tab, width);
        const read = `(${measureKinds})(window,${JSON.stringify(text)},${JSON.stringify(kinds)})`;
        const data = await tab.evaluate(read);
        deepEqual(Object.keys(data), kinds);
        if (renderer === '/live') live.set(width, data);
        // Prove every narrow run would fail if its width correction were lost. Restore the same DOM.
        const bypass = width === 1440 && text === narrow && await tab.evaluate(`(() => {
          const nodes = [...document.querySelectorAll('[data-section="matrix"] [style]')];
          const saved = nodes.map(node => node.getAttribute('style'));
          try {
            for (const node of nodes) node.style.removeProperty('max-inline-size');
            return ${read};
          } finally {
            nodes.forEach((node, i) => node.setAttribute('style', saved[i]));
          }
        })()`);
        for (const type of kinds) {
          const where = [renderer, width, label, type].join(' ');
          equal(data[type].length, expected[type], where + ' missing text');
          for (const [i, { median, longest, box, tag }] of data[type].entries()) {
            const at = where + ' ' + tag + i;
            const delta = renderer === 'canvas'
              ? Math.max(...box.map((value, j) => Math.abs(value - live.get(width)[type][i].box[j]))) : 0;
            if (bypass) ok(bypass[type][i].longest > 80, at + ' insensitive to bypass');
            if (width === 1440) t.diagnostic(`${at}: ${median}/${longest} Δ${delta}`);
            ok(box.every(Number.isFinite) && box[2] > 0 && box[3] > 0, at);
            if (!(longest > 0 && longest <= 80)) issues.push(at + ': longest ' + longest);
            if (width >= 1280 && text === ordinary && !(median >= 60 && median <= 75)) {
              issues.push(at + ': median ' + median);
            }
            if (!(delta <= 1)) issues.push(at + ': Δ' + delta + ' ' + box + ' vs ' + live.get(width)[type][i].box);
          }
        }
      }
    }
  }
  deepEqual(issues, []);
});
