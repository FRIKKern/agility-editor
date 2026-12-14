import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { FRAMES } from '../judge/browser/measure.mjs';
import { prove, startDevServer } from './dev.mjs';
import { freePort, startTestChrome } from './lib/chrome.mjs';
import { fluidSections } from './lib/fluid-sections.mjs';

function checkBoxes({ section, rev }, { bundle, findings }) {
  equal(bundle.rev, rev);
  const expected = section.blocks.length ? section.blocks.map(({ id }) => id) : ['live-empty'];
  deepEqual(bundle.reading_order, expected);
  deepEqual(findings.filter(({ law }) => law === 'incomplete'), []);
  equal(bundle.diffs.length, FRAMES.length);
  let worst = 0;
  for (const { name, w: width } of FRAMES) {
    const boxes = bundle.boxes[name][width];
    deepEqual(boxes.map(({ block }) => block), expected, `missing boxes at ${width}px`);
    const diff = bundle.diffs.find((row) => row.frame === name && row.width === width);
    ok(diff && Number.isFinite(diff.changed_px), `missing comparison at ${width}px`);
    ok(diff.changed_px <= 1, `box drift at ${width}px: ${diff.changed_px}px`);
    worst = Math.max(worst, diff.changed_px);
  }
  return worst;
}

async function plantDrift(origin, draft, port) {
  const shifted = structuredClone(draft);
  const { wide } = shifted.section.layout.frames;
  const [place] = Object.values(wide.places);
  const { area } = place;
  if (area[3] - area[1] > 1) area[1]++;
  else if (area[1] > 1) area[1]--;
  else area[3]++;
  const proof = await prove(origin, shifted, FRAMES, port);
  throws(() => checkBoxes(draft, proof), /box drift at/);
}

test('every pinned Fluid section imports and matches /live within 1px', { timeout: 810000 }, async (context) => {
  deepEqual(FRAMES.map(({ w: width }) => width), [320, 480, 768, 1280, 1440]);
  const sections = await fluidSections();
  const port = await freePort();
  const server = await startDevServer(0);
  context.after(() => server.close());
  ok(await startTestChrome(context, port), 'Chrome required');
  const { origin } = new URL(server.url);
  let measured = 0, blocks = 0, empty = 0, worst = 0;
  for (const section of sections) {
    try {
      const saved = await fetch(`${origin}/api/draft`, { method: 'PUT', body: JSON.stringify({ section }) });
      equal(saved.status, 200);
      const draft = await saved.json();
      deepEqual(draft.section, section);
      const proof = await prove(origin, draft, FRAMES, port);
      worst = Math.max(worst, checkBoxes(draft, proof));
      if (!section.blocks.length) empty++;
      else if (!blocks) await plantDrift(origin, draft, port);
      blocks += section.blocks.length;
      measured++;
    } catch (cause) {
      throw new Error(`Fluid section ${measured + 1} of ${sections.length} failed`, { cause });
    }
  }
  equal(measured, sections.length);
  ok(blocks > 0, 'the drift plant needs a block');
  context.diagnostic(`${measured} sections, ${blocks} blocks, ${empty} empty fallbacks, max drift ${worst}px`);
});
