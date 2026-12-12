// Check page at 200 % text, in headless Chrome against the dev server. The starting page and the M1 page pass the
// 200 % pass, with nothing found. A fixture of /live with #547 undone (the frame queries unnamed, so the section's
// word-fit container answers them, as after #541) squeezes the heading and the paragraph at 1544 px, and Check page
// says so in the author's words. The fixture lives in this test only. With CI_FONT=1 it runs with CI's text.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { freePort } from '../src/element/chrome-harness.mjs';
import { proofIssueList } from '../src/core/proof-issues.js';
import { createM1Page } from '../src/model/m1-page.js';
import { prove, startDevServer } from './dev.mjs';
import { withAssetBase } from './lib/barkui-serve.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { LARGE_LAW, largeTextFindings, measureLarge } from './lib/proof-canvas.mjs';

/** #547 undone: the frame queries lose the body's name. */
const before547 = (html) => html.replace(/container-name: page; /g, '').replace(/@container page \(/g, '@container (');

test('Check page finds blocks squeezed at 200 % text, and finds nothing on pages that hold', {
  skip: !findChrome(), timeout: 240000,
}, async (t) => {
  const port = await freePort();
  const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
  const dir = await mkdtemp(join(tmpdir(), 'agility-large-text-'));
  let pid;
  t.after(async () => {
    try { await stopOwnedChrome(port, pid); }
    finally {
      await server.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
  pid = await startTestChrome(t, port);
  const origin = new URL(server.url).origin;
  const api = async (path, init = {}) => (await fetch(`${origin}${path}`, init)).json();

  for (const { name, put } of [{ name: 'the starting page', put: null },
    { name: 'the M1 page', put: { section: createM1Page() } }]) {
    const draft = put ? await api('/api/draft', { method: 'PUT', body: JSON.stringify(put) }) : await api('/api/draft');
    const { bundle, findings } = await api('/api/proof', { method: 'POST' });
    equal(bundle.rev, draft.rev, name);
    deepEqual(bundle.laws.find(({ id }) => id === LARGE_LAW), { id: LARGE_LAW, status: 'pass', measured: 0,
      threshold: 0 }, name);
    deepEqual(findings.filter(({ law }) => law === LARGE_LAW), [], name);
    equal(bundle.status, 'pass', `${name}: ${JSON.stringify(bundle.laws.filter(({ status }) => status !== 'pass'))}`);
  }

  const section = createM1Page();
  const live = await (await fetch(`${origin}/live`)).text();
  const undone = before547(live);
  ok(undone !== live && !undone.includes('@container page'), 'the fixture undoes #547');
  const file = join(dir, 'live.html');
  await writeFile(file, withAssetBase(undone, origin));
  const found = largeTextFindings(await measureLarge(file, port), section);
  console.log(JSON.stringify(found));
  deepEqual(found.map(({ kind, blockId, widths }) => [kind, blockId, widths]),
    [['squeezed', 'h1', [1544]], ['squeezed', 'p1', [1544]]]);
  const [heading] = proofIssueList([{ id: LARGE_LAW, status: 'fail', measured: 2 }], found, section.blocks);
  const { drawn, span } = found[0];
  ok(drawn < span * 0.9, `${drawn} of ${span}`);
  equal(heading.text, `Heading “Hero” is squeezed to ${drawn} of its ${span} px at 200 % text, 1544 px wide. `
    + 'Readers who enlarge their text get a narrow strip.');
});
