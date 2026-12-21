// Enumerate the actual text styles under each contract. Include the variants that the
// one-example-per-kind matrix doesn't exercise. No unclassified run gets a free pass.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { measureWidth } from '../src/canvas/reader-type.js';
import { journeyTab } from '../test-support/journey-tab.mjs';
import { previewWidth, renderers, show } from '../test-support/published-reader.mjs';
import { kinds, matrix, measureKinds, ordinary } from '../test-support/type-matrix.mjs';

const eyebrow = 'Straßenfest in Berlin – Musik und Straßenkunst auf der Hauptstraße am 12. August';
const invitation = 'Vi inviterer deg til en hyggelig kveld i den lille kirken den siste helgen i mai!';

function styles(text, canvas) {
  const { section, expected } = matrix(text);
  const names = [...kinds];
  const add = (name, block, count = 1) => {
    names.push(name);
    section.blocks.push({ id: 'kind-' + name, ...block });
    expected[name] = count;
  };
  for (const level of [1, 3, 4, 5, 6]) add('h' + level, { type: 'heading', level, heading: text });
  add('lead-title', { type: 'heading', level: 1, tone: 'lead', heading: text });
  add('lead-intro', { type: 'paragraph', tone: 'lead', text });
  add('lead-action', { type: 'action', tone: 'lead', label: text, href: '/guide' });
  add('metric', { type: 'callout', tone: 'metric', title: text, text }, 2);
  if (canvas) add('plain-action', { type: 'action', label: text });
  if (canvas) add('plain-link', { type: 'link', label: text });
  return { section, expected, names };
}

test('TYPE-1 limits every painted style in its own font after transformation', { timeout: 120000 }, async (t) => {
  const tab = await journeyTab(t), issues = [];
  const clusters = new Intl.Segmenter('und', { granularity: 'grapheme' });
  let checked = 0, bounded = 0, maxDelta = 0;
  equal(eyebrow.length, 80);
  equal(eyebrow.toUpperCase().length, 83);
  equal(invitation.length, 81);
  /** @type {[string, string, number][]} */
  const samples = [
    ['title', invitation, 32], ['upper', eyebrow, 16], ['ordinary', ordinary, 16],
    // Tight italic punctuation, hair spaces and bold letters beside thin spaces.
    ['punctuation', ',^'.repeat(80), 32], ['hair', 'x' + '\u200a'.repeat(160) + 'x', 32],
    ['thin', 'G\u2009'.repeat(80) + 'G', 16], ['spaces', 'p '.repeat(80) + 'p', 32],
    ['narrow', 'il'.repeat(80), 16], ['joined', 'v\u200b\u200c\u200d.'.repeat(80), 32],
    ['bom', 'v\ufeff.'.repeat(80), 16],
  ];
  for (const [sample, text, root] of samples) {
    const live = new Map();
    for (const renderer of renderers) {
      const { section, expected, names } = styles(text, renderer === 'canvas');
      await show(tab, renderer, section, root, 1440);
      if (renderer === 'canvas') await previewWidth(tab, 1440);
      const data = await tab.evaluate(`(${measureKinds})(window,${JSON.stringify(text)},${JSON.stringify(names)})`);
      deepEqual(Object.keys(data), names);
      for (const name of names) {
        const where = [renderer, sample, name].join(' ');
        equal(data[name].length, expected[name], where);
        for (const [i, run] of data[name].entries()) {
          const { cap, sameFont, font, median, longest, box, tag } = run;
          const key = name + '/' + i, at = where + '/' + i;
          if (renderer === '/live') live.set(key, box);
          const delta = renderer === 'canvas' && live.has(key)
            ? Math.max(...box.map((x, j) => Math.abs(x - live.get(key)[j]))) : 0;
          checked++;
          maxDelta = Math.max(maxDelta, delta);
          if (sample === 'ordinary' || (sample === 'title' && name === 'callout') ||
            (sample === 'upper' && name === 'eyebrow')) {
            t.diagnostic(`${at} ${tag} ${font} ${median}/${longest} width=${box[2]} cap=${cap} Δ${delta}`);
          }
          if (!(delta <= 1)) issues.push(at + ' canvas difference ' + delta);
          if (!(longest > 0 && longest <= 80)) issues.push(at + ' longest ' + longest);
          const upper = name === 'eyebrow';
          equal(font.endsWith('/uppercase'), upper, at);
          const direct = tag.startsWith('h') || name === 'action' || name === 'lead-action';
          const cell = renderer === 'standalone' && direct;
          // Each of these composite fixtures ends in a nested paragraph. Earlier labels are plain runs.
          const nested = ['columns', 'expandable', 'steps', 'tabs'].includes(name) && i === expected[name] - 1;
          const body = name === 'paragraph' || name === 'lead-intro' || nested;
          const role = upper ? 'eyebrow' : cell ? 'cell' : body ? 'body' : 'plain';
          // Count emitted text, including the dash added to a quote attribution.
          const limit = measureWidth(run.words, role);
          const painted = upper ? run.words.toUpperCase() : run.words;
          const visible = [...clusters.segment(painted)]
            .filter(({ segment }) => !/^[\u200b-\u200d\ufeff]+$/u.test(segment));
          if (visible.length > 80) {
            bounded++;
            if (!limit) issues.push(at + ' missing bound');
          }
          if (cap !== limit || (limit && !sameFont)) issues.push(at + ' ' + font + ' ' + cap + ' vs ' + limit);
          ok(box.every(Number.isFinite) && box[2] > 0 && box[3] > 0, at);
        }
      }
    }
  }
  ok(checked > 0 && bounded > 0);
  t.diagnostic(`${checked} painted runs, ${bounded} over 80 before wrapping, maximum canvas difference ${maxDelta}px`);
  deepEqual(issues, []);
});

test('an authored heading stays measured when its section has no blocks', async (t) => {
  const tab = await journeyTab(t), { section } = matrix('unused');
  section.blocks = [];
  section.title = 'il'.repeat(41);
  const results = [];
  for (const renderer of ['/live', 'site']) {
    await show(tab, renderer, section, 16, 1440);
    const result = await tab.evaluate(`(() => {
      const title = document.querySelector('[data-live-empty] :is(h1,h2)');
      title.style.font = 'bold 40px Arial';
      const range = document.createRange();
      range.selectNodeContents(title);
      const lines = () => range.getClientRects().length;
      const cap = title.style.maxInlineSize, measured = lines();
      title.style.removeProperty('max-inline-size');
      return { renderer: '${renderer}', text: title.textContent, cap, measured, uncapped: lines() };
    })()`);
    t.diagnostic(JSON.stringify(result));
    results.push(result);
  }
  for (const { renderer, text, cap, measured, uncapped } of results) {
    equal(text, section.title, renderer);
    equal(uncapped, 1, renderer + ' insensitive to bypass');
    equal(cap, '25ch', renderer);
    ok(measured > 1, renderer);
  }
});
