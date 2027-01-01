import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { FRAMES } from '../judge/browser/measure.mjs';
import { prove, startDevServer } from './dev.mjs';
import { resolveAsset } from './lib/barkui-serve.mjs';
import { freePort, startTestChrome } from './lib/chrome.mjs';
import { fluidSections } from './lib/fluid-sections.mjs';
import { writeOneFile } from './lib/one-file.mjs';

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

// Browsers that measure at once, each with a server of its own, as a server has one draft. With one browser this was
// the longest job in CI. They ask for each of the editor's files once, not again for every page, and get its scripts as
// one file, as the tests do (scripts/dev.mjs).
const AT_ONCE = 3;
process.env.AGILITY_KEEP_FILES = '1';

/** The blank section with its box moved, on a server of its own: a browser has kept the first one's files. */
async function plantEmpty(context, section, port) {
  const server = await startDevServer(0, prove, shiftEmptyBox);
  context.after(() => server.close());
  const { origin } = new URL(server.url);
  const saved = await fetch(`${origin}/api/draft`, { method: 'PUT', body: JSON.stringify({ section }) });
  equal(saved.status, 200);
  const draft = await saved.json();
  return { draft, shifted: await prove(origin, draft, FRAMES, port) };
}

test('every pinned Fluid section imports and matches /live within 1px', { timeout: 810000 }, async (context) => {
  deepEqual(FRAMES.map(({ w: width }) => width), [320, 480, 768, 1280, 1440]);
  const own = mkdtempSync(join(tmpdir(), 'fluid-page-'));
  context.after(() => rmSync(own, { recursive: true, force: true }));
  process.env.AGILITY_ONE_FILE = join(own, 'page.json');
  await writeOneFile(process.cwd(), process.env.AGILITY_ONE_FILE);
  const sections = await fluidSections(), left = [...sections.entries()];
  let measured = 0, blocks = 0, empty = 0, worst = 0;
  const emptyMax = FRAMES.map(() => 0);
  // Takes the next section that is left, until there are none. The plants come with the first sections of their kind.
  const measure = async () => {
    const port = await freePort();
    const server = await startDevServer(0, prove);
    context.after(() => server.close());
    ok(await startTestChrome(context, port), 'Chrome required');
    const { origin } = new URL(server.url);
    for (let next = left.shift(); next; next = left.shift()) {
      const [at, section] = next;
      try {
        const saved = await fetch(`${origin}/api/draft`, { method: 'PUT', body: JSON.stringify({ section }) });
        equal(saved.status, 200);
        const draft = await saved.json();
        deepEqual(draft.section, section);
        const proof = await prove(origin, draft, FRAMES, port);
        worst = Math.max(worst, checkBoxes(draft, proof));
        if (!section.blocks.length) {
          for (const [index, { changed_px }] of proof.bundle.diffs.entries()) {
            emptyMax[index] = Math.max(emptyMax[index], changed_px);
          }
          if (!empty) {
            const { draft: planted, shifted } = await plantEmpty(context, section, port);
            deepEqual(shifted.bundle.boxes, proof.bundle.boxes);
            throws(() => checkBoxes(planted, shifted), /box drift at/);
            const drift = shifted.bundle.diffs.map(({ changed_px }) => changed_px);
            deepEqual(drift, FRAMES.map(() => 4));
            context.diagnostic(`empty canvas plant caught: ${drift} px`);
          }
          empty++;
        } else if (!blocks) {
          const drift = await plantDrift(origin, draft, port);
          context.diagnostic(`populated canvas plant caught: ${drift} px`);
        }
        blocks += section.blocks.length;
        measured++;
      } catch (cause) {
        throw new Error(`Fluid section ${at + 1} of ${sections.length} failed`, { cause });
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, measure));
  equal(measured, sections.length);
  ok(blocks > 0, 'the drift plant needs a block');
  ok(empty > 0, 'the empty canvas plant needs a blank section');
  context.diagnostic(`${measured} sections, ${blocks} blocks, ${empty} empty canvases, max drift ${worst}px`);
  context.diagnostic(`empty max drift at ${FRAMES.map(({ w }) => w)} px: ${emptyMax} px`);
});
