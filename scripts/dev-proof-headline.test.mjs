// The Proof headline is honest across all surfaces and a publish request keeps it, in headless Chrome against the dev
// server at 1440×900 and 390×844: the starting page reads "Clean on Web" with the Email and Terminal differences the
// surface line counts; cut to its heading and paragraph it reads clean on all three, once; with its only H1 bound to
// a new, empty field it reads "with gaps" and its width line parses, as with a paragraph filled from a field the
// document no longer has, which the line names; a skipped heading level reads "Blocked";
// before a check it reads "Not checked yet". Each check changes the status region once after "Checking", while the
// region is quiet because focus moves to the result and reads it; a publish request leaves it alone: it adds the
// next step outside it and moves focus to it, so the status is read once. Set
// AGILITY_PROOF_HEADLINE_EVIDENCE to a folder to save each look there, light and dark.
import { deepEqual, equal, fail, match, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const EVIDENCE = process.env.AGILITY_PROOF_HEADLINE_EVIDENCE;
const CHECK = '#check [data-slot=button]';
const PUBLISH = 'ui-button[aria-label="Publish request"] [data-slot=button]';
const LAYOUT = 'The live page matches the canvas at all 5 widths.';
const GAP = `${LAYOUT} 1 block is left out until it is filled, so it wasn’t measured.`;
const NEXT = new RegExp('^This version of the page passed Check page and is ready to publish\\. Your site publishes '
  + 'it; this local copy of the editor doesn’t, so nothing was sent\\.$');
const STARTER = 'Clean on Web · Email: 1 difference from Web · Terminal: 2';
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;

/** Records the status region's read-out text at each change. */
const RECORDER = `window.announced = [];
document.addEventListener('DOMContentLoaded', () => {
  const region = document.getElementById('proof-status');
  // Whether the region speaks is no change of its words.
  new MutationObserver((records) => records.some(({ attributeName }) => attributeName !== 'aria-live')
    && announced.push(region.innerText.trim()))
    .observe(region, { subtree: true, childList: true, characterData: true, attributes: true });
});`;

async function until(read, what) {
  let value;
  for (let attempt = 0; attempt < 600; attempt++) {
    value = await read().catch(() => undefined);
    if (value) return value;
    await setTimeout(100);
  }
  fail(`${what}: ${JSON.stringify(value)}`);
}

test('the Proof headline names reader gaps, and a publish request keeps the result and adds the next step',
  { timeout: 600000, skip: !findChrome() }, async (t) => {
    const port = await freePort();
    const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally {
        try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
      }
    });
    if (EVIDENCE) await mkdir(EVIDENCE, { recursive: true });
    const draftUrl = new URL('/api/draft', server.url);
    const start = await fetch(draftUrl).then((response) => response.json());
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { evaluate, send, key } = tab;
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: RECORDER });

    const scheme = (value) => send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value }],
    });
    const shot = async (name, width) => {
      await evaluate(`${q('[aria-labelledby=proof-label]')}.scrollIntoView({ block: 'center' })`);
      for (const theme of ['light', 'dark']) {
        await scheme(theme);
        await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
        if (!EVIDENCE) continue;
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(EVIDENCE, `${name}-${width}-${theme}.png`), Buffer.from(data, 'base64'));
      }
      await scheme('light');
    };
    /** Saves the starting page changed by `edit`, opens the editor and checks the page. */
    const checkPage = async (edit, fields = []) => {
      const section = structuredClone(start.section);
      edit(section.blocks, section);
      const put = await fetch(draftUrl, { method: 'PUT', body: JSON.stringify({ section, fields }) });
      equal(put.status, 200, await put.text());
      equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
      await until(() => evaluate(`document.readyState === 'complete' && ${q('bp-agility')}?.readOnly === false
        && !${q('#check')}.hasAttribute('disabled') && !!${q(PUBLISH)}`), 'the editor is ready');
      await evaluate(`document.fonts.ready.then(() => {
        announced.length = 0;
        window.before = ${q('#proof-status')}.innerText.trim();
      })`);
      await evaluate(`${q(CHECK)}.scrollIntoView({ block: 'center' })`);
      await tab.click(CHECK);
      const state = await until(() => evaluate(`(() => {
        const text = ${q('#proof-state')}.textContent;
        return !['Not checked yet', 'Checking'].includes(text) && text;
      })()`), 'the check ends');
      await until(() => evaluate(`!${q('[data-slot=agility-surface-parity]')}.hasAttribute('aria-busy')`),
        'the surface comparison ends');
      await setTimeout(1000);
      // Each check changes the region twice at most: "Checking", then its result, which stays put and is read by focus.
      const said = await evaluate('announced.filter((text, at, all) => text !== (at ? all[at - 1] : before))');
      equal(said.length, 2, JSON.stringify(said));
      match(said[0], /^Checking\b/);
      equal(said[1], await evaluate(`${q('#proof-status')}.innerText.trim()`));
      deepEqual(await evaluate(`[document.activeElement.id, ${q('#proof-status')}.getAttribute('aria-live')]`),
        ['proof-status', 'off'], 'the result is read by focus, the region quiet');
      const lines = await evaluate(`['#proof-summary', '#proof-surfaces', '#proof-warnings']
        .map((id) => ${q('#proof-status')}.querySelector(id).innerText)`);
      // The headline counts what the surface line next to the switch counts, in the same words.
      const bar = await evaluate(`${q('[data-slot=agility-surface-parity]')}.textContent`);
      for (const [words] of state.matchAll(/\w+: \d+( differences? from Web)?|\d+ problems? on Web/g)) {
        ok(bar.includes(words), `${state} | ${bar}`);
      }
      return { state, lines };
    };
    /** Presses Publish request from the keyboard; returns the next step and the focused node's name and words. */
    const publish = async () => {
      const before = await evaluate(`${q('#proof-status')}.innerText.trim()`);
      await evaluate(`announced.length = 0; ${q(PUBLISH)}.focus()`);
      await key('Enter');
      await until(() => evaluate("document.activeElement.id === 'proof-status'"), 'focus moves to the status');
      await setTimeout(300);
      deepEqual(await evaluate('announced'), [], 'the status region does not change, so focus reads it once');
      equal(await evaluate(`${q('#proof-status')}.innerText.trim()`), before);
      const next = await evaluate(`${q('#proof-next')}.hidden ? '' : ${q('#proof-next')}.textContent`);
      const { nodes } = await send('Accessibility.getFullAXTree');
      const status = nodes.find(({ role, focused, properties }) => role?.value === 'status'
        && (focused?.value || properties?.some(({ name, value }) => name === 'focused' && value.value)));
      return { next, name: status?.name?.value, description: status?.description?.value ?? '' };
    };

    for (const [width, height] of [[1440, 900], [390, 844]]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await scheme('light');

      const allClean = await checkPage((blocks, { layout }) => {
        for (const { id } of blocks.splice(2)) {
          for (const frame of Object.values(layout.frames)) delete frame.places?.[id];
        }
      });
      equal(allClean.state, 'Clean on Web, Email and Terminal', `${width}: ${JSON.stringify(allClean)}`);
      equal(allClean.lines[1], '', 'no surface note');
      await shot('all-clean', width);

      const clean = await checkPage(() => {});
      equal(clean.state, STARTER, `${width}: ${JSON.stringify(clean)}`);
      equal(clean.lines[0], LAYOUT);
      await shot('clean', width);
      const cleanPublish = await publish();
      match(cleanPublish.next, NEXT);
      equal(cleanPublish.name, 'Proof');
      ok(cleanPublish.description.startsWith(STARTER), cleanPublish.description);
      ok(cleanPublish.description.endsWith(cleanPublish.next), cleanPublish.description);
      equal(await evaluate(`${q('#proof-state')}.textContent`), STARTER);
      await shot('clean-publish-request', width);

      const missing = await checkPage(([h1]) => { h1.binding = { field: 'title' }; },
        [{ name: 'title', title: 'Page title', type: 'string' }]);
      equal(missing.state, 'Clean on Web, with gaps · Email: 2 differences from Web · Terminal: 3',
        `${width}: ${JSON.stringify(missing)}`);
      equal(missing.lines[0], GAP);
      match(missing.lines[1], /^Page title has no value yet\. Readers won’t see it\./);
      await shot('missing-h1', width);
      const gapPublish = await publish();
      // the gap Proof lists is counted, never called ready: it warns, as the note does, and doesn't block
      match(gapPublish.next, /^Checked: 1 block readers won’t see\. It doesn’t block publishing\. Your site publishes/);
      ok(gapPublish.description.startsWith('Clean on Web, with gaps'), gapPublish.description);
      await shot('missing-h1-publish-request', width);

      // A paragraph filled from a field a save from elsewhere dropped: it warns with gaps, names the field, and
      // Publish request stays, as for an empty field. The first save brings the field, the second takes it out.
      const goneSection = structuredClone(start.section);
      const fill = (blocks) => { blocks.find(({ type }) => type === 'paragraph').binding = { field: 'intro' }; };
      fill(goneSection.blocks);
      equal((await fetch(draftUrl, { method: 'PUT', body: JSON.stringify({ section: goneSection }) })).status, 200);
      const gone = await checkPage(fill);
      match(gone.state, /^Clean on Web, with gaps · /, `${width}: ${JSON.stringify(gone)}`);
      equal(gone.lines[0], `${LAYOUT} 1 block is filled from “intro”, which the document no longer has, so it `
        + 'wasn’t measured.');
      await shot('gone-field', width);
      match((await publish()).next, /^Checked: 1 block readers won’t see\. It doesn’t block publishing\./);

      const blocked = await checkPage(([h1]) => { h1.level = 3; });
      equal(blocked.state, 'Blocked', `${width}: ${JSON.stringify(blocked)}`);
      equal(await evaluate(`${q(PUBLISH)}.getAttribute('aria-disabled')`), 'true');
      await evaluate(`announced.length = 0; ${q(PUBLISH)}.focus()`);
      await key('Enter');
      await setTimeout(300);
      deepEqual(await evaluate(`[announced.length, ${q('#proof-next')}.hidden, ${q('#proof-state')}.textContent]`),
        [0, true, 'Blocked'], 'a blocked proof has no next step');
      await shot('blocked', width);
      await evaluate(`${q('bp-agility')}.dispatchEvent(new Event('bp-agility:ops'))`);
      await until(() => evaluate(`${q('#proof-state')}.textContent === 'Not checked yet'`), 'an edit: not checked');
      equal(await evaluate(`${q('#proof-status')}.getAttribute('tabindex')`), '-1', 'no Tab stop without a result');
      await shot('unchecked', width);
    }
  });
