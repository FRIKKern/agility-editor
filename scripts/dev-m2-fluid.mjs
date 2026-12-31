import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { FRAMES } from '../judge/browser/measure.mjs';
import { prove, startDevServer } from './dev.mjs';
import { resolveAsset } from './lib/barkui-serve.mjs';
import { freePort, startTestChrome } from './lib/chrome.mjs';
import { fluidSections } from './lib/fluid-sections.mjs';

// Sections measured at a time. Each lane has a server and a Chrome of its own, so no port, profile or draft is shared.
const LANES = 4;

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
  return proof.bundle.diffs.map(({ changed_px }) => changed_px);
}

function shiftEmptyBox(assets, pathname) {
  const asset = resolveAsset(assets, pathname);
  if (pathname !== '/src/canvas/empty-page.js') return asset;
  const body = asset.body.toString().replace('return box;', 'box.style.translate = "4px"; return box;');
  return { ...asset, body };
}

test('every pinned Fluid section imports and matches /live within 1px', { timeout: 810000 }, async (context) => {
  deepEqual(FRAMES.map(({ w: width }) => width), [320, 480, 768, 1280, 1440]);
  const sections = await fluidSections();
  // The two plants: the first section with a block, and the first without.
  const populated = sections.findIndex((section) => section.blocks.length);
  const blank = sections.findIndex((section) => !section.blocks.length);
  let next = 0, measured = 0, blocks = 0, empty = 0, worst = 0;
  const emptyMax = FRAMES.map(() => 0);
  /** @type {{ index: number, cause: any }[]} */
  const failed = [];
  const lane = async () => {
    const port = await freePort();
    let readAsset = resolveAsset;
    const server = await startDevServer(0, prove, (assets, pathname) => readAsset(assets, pathname));
    context.after(() => server.close());
    ok(await startTestChrome(context, port), 'Chrome required');
    const { origin } = new URL(server.url);
    // One red section stops every lane after the section it is on.
    while (!failed.length && next < sections.length) {
      const index = next++, section = sections[index];
      try {
        const saved = await fetch(`${origin}/api/draft`, { method: 'PUT', body: JSON.stringify({ section }) });
        equal(saved.status, 200);
        const draft = await saved.json();
        deepEqual(draft.section, section);
        const proof = await prove(origin, draft, FRAMES, port);
        worst = Math.max(worst, checkBoxes(draft, proof));
        if (!section.blocks.length) {
          for (const [frame, { changed_px }] of proof.bundle.diffs.entries()) {
            emptyMax[frame] = Math.max(emptyMax[frame], changed_px);
          }
          empty++;
        }
        if (index === blank) {
          readAsset = shiftEmptyBox;
          const shifted = await prove(origin, draft, FRAMES, port);
          readAsset = resolveAsset;
          deepEqual(shifted.bundle.boxes, proof.bundle.boxes);
          throws(() => checkBoxes(draft, shifted), /box drift at/);
          const drift = shifted.bundle.diffs.map(({ changed_px }) => changed_px);
          deepEqual(drift, FRAMES.map(() => 4));
          context.diagnostic(`empty canvas plant caught: ${drift} px`);
        } else if (index === populated) {
          const drift = await plantDrift(origin, draft, port);
          context.diagnostic(`populated canvas plant caught: ${drift} px`);
        }
        blocks += section.blocks.length;
        measured++;
      } catch (cause) {
        failed.push({ index, cause });
      }
    }
  };
  await Promise.all(Array.from({ length: LANES }, lane));
  failed.sort((a, b) => a.index - b.index);
  const name = ({ index }) => `Fluid section ${index + 1} of ${sections.length}`;
  for (const one of failed) context.diagnostic(`${name(one)} failed: ${one.cause?.message ?? one.cause}`);
  if (failed.length) throw new Error(`${name(failed[0])} failed`, { cause: failed[0].cause });
  equal(measured, sections.length);
  ok(blocks > 0, 'the drift plant needs a block');
  ok(empty > 0, 'the empty canvas plant needs a blank section');
  context.diagnostic(`${measured} sections, ${blocks} blocks, ${empty} empty canvases, max drift ${worst}px`);
  context.diagnostic(`empty max drift at ${FRAMES.map(({ w }) => w)} px: ${emptyMax} px`);
});
