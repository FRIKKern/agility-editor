// Check page says what happened, in headless Chrome against the dev server at 1440×900 and 390×844, light and dark:
// the page and the focus stay, by key and by mouse, and the answer is said once: by the bar, or by the result's own
// region where it stands in the window. Show result goes there, with its ring, in view. The headline gives the counts
// the line under it gives. States: clean on every
// surface, clean on Web with Email and Terminal differing (starter words included), a link to a missing link target
// (a problem on Web, never "Clean on Web"), Email that can't be built (its image's address is refused: a problem on Web
// too), Blocked, then Not checked yet after an edit. Set
// AGILITY_CHECK_RESULT_EVIDENCE to a folder to save each look there.
import { deepEqual, equal, fail, match, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { SHOW_RESULT } from '../test-support/show-result.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const EVIDENCE = process.env.AGILITY_CHECK_RESULT_EVIDENCE;
const CHECK = '#check [data-slot=button]';
const DEAD = /^Action “Return to the top” links to #nowhere\b/;
const REFUSED = /^Image “[^”]+” has an address the web page can’t use\./;
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;

/** Records each change of the status region's words, with whether the region was live then. */
const RECORDER = `window.said = [];
document.addEventListener('DOMContentLoaded', () => {
  const region = document.getElementById('proof-status');
  new MutationObserver(() => said.push([region.innerText.trim(), region.getAttribute('aria-live') !== 'off']))
    .observe(region, { subtree: true, childList: true, characterData: true });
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

/** The counts a text gives: problems on Web, and each surface's differences from Web (or "can't be built"). */
function counts(/** @type {string} */ text) {
  const found = {};
  for (const [, n, name] of text.matchAll(/(\d+) problems? on (Web)/g)) found[name] = Number(n);
  for (const [, name, n] of text.matchAll(/(Email|Terminal): (\d+)/g)) found[name] = Number(n);
  for (const [, name, n] of text.matchAll(/(Email|Terminal) shows (\d+) differences?/g)) found[name] = Number(n);
  for (const [, name] of text.matchAll(/(Email|Terminal) can’t be built/g)) found[name] = 'unbuilt';
  return found;
}

test('Check page moves nothing, and the headline counts what the line under it lists',
  { timeout: 600000, skip: !findChrome() }, async (t) => {
    const port = await freePort();
    ok(port > 18000 || port < 8792, `port ${port}`);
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
    const { evaluate, send } = tab;
    const { press } = keyboard(tab);
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: RECORDER });
    const frames = () => evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');

    /** Saves the starting page changed by `edit`, opens it and presses Check page from the keyboard. */
    const checkPage = async (/** @type {(blocks: any[], section: any) => void} */ edit, mouse = false) => {
      const section = structuredClone(start.section);
      edit(section.blocks, section);
      const put = await fetch(draftUrl, { method: 'PUT', body: JSON.stringify({ section, fields: [] }) });
      equal(put.status, 200, await put.text());
      equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
      await until(() => evaluate(`document.readyState === 'complete' && ${q('bp-agility')}?.readOnly === false
        && !${q('#check')}.hasAttribute('disabled')`), 'the editor is ready');
      await evaluate(`document.fonts.ready.then(() => {
        said.length = 0;
        said.push([${q('#proof-status')}.innerText.trim(), false]);
        ${mouse ? `${q(CHECK)}.scrollIntoView({ block: 'center' })` : `${q(CHECK)}.focus()`};
      })`);
      const from = await evaluate('[scrollY, document.activeElement.id]');
      if (mouse) await tab.click(CHECK);
      else await press('Enter');
      const state = await until(() => evaluate(`(() => {
        const text = ${q('#proof-state')}.textContent;
        return !['Not checked yet', 'Checking'].includes(text) && text;
      })()`), 'the check ends');
      await until(() => evaluate(`!${q('[data-slot=agility-surface-parity]')}.hasAttribute('aria-busy')`),
        'the surface comparison ends');
      await setTimeout(500);
      await frames();
      const at = await evaluate('[scrollY, document.activeElement.matches("#check *, body")]');
      deepEqual(at, [from[0], true], 'neither the page nor the focus moved');
      return {
        state: await evaluate(`${q('#proof-state')}.textContent`),
        note: await evaluate(`${q('#proof-surfaces')}.innerText`),
        first: state,
      };
    };

    /** Show result: focus sits on the result, with a ring, inside the window. The region spoke only "Checking", unless
     * it stood in the window: then it said the answer itself. */
    const resultHasFocus = async (/** @type {string} */ at) => {
      const seen = await evaluate(`${q(CHECK)}.textContent === 'Check page'`);
      const spoken = await evaluate('said.filter(([text, live], at) => at && live && text !== said[at - 1][0])');
      ok(await evaluate(SHOW_RESULT), at);
      await frames();
      const look = await evaluate(`(() => {
        const node = document.activeElement;
        const { left, right, top, bottom } = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        const ring = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
        const inside = (x, y) => node.contains(document.elementFromPoint(x, y));
        return {
          id: node.id, visible: node.matches(':focus-visible'),
          ring: style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) >= 2,
          inView: top - ring >= 0 && bottom + ring <= innerHeight && left - ring >= 0 && right + ring <= innerWidth
            && inside((left + right) / 2, top + 2) && inside((left + right) / 2, bottom - 2),
        };
      })()`);
      deepEqual(look, { id: 'proof-status', visible: true, ring: true, inView: true }, at);
      equal(spoken[0][0].split('\n')[0], 'Checking', at);
      equal(spoken.length, seen ? 2 : 1, `${at}: the region says it once, and only where it is seen: ${spoken}`);
      const { nodes } = await send('Accessibility.getFullAXTree');
      const status = nodes.find(({ role, properties }) => role?.value === 'status'
        && properties?.some(({ name, value }) => name === 'focused' && value.value));
      equal(status?.name?.value, 'Proof', at);
      ok(status?.description?.value.startsWith(await evaluate(`${q('#proof-state')}.textContent`)), at);
    };

    const shot = async (/** @type {string} */ name, /** @type {string} */ at) => {
      if (!EVIDENCE) return;
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(EVIDENCE, `${name}-${at}.png`), Buffer.from(data, 'base64'));
    };

    for (const [width, height] of [[1440, 900], [390, 844]]) {
      for (const theme of [width === 390 ? 'light' : 'dark']) {
        const at = `${width}-${theme}`;
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
        /** Checks a page, then that its result has focus and that its headline and note count alike. */
        const look = async (/** @type {string} */ name, /** @type {(blocks: any[], section: any) => void} */ edit,
          mouse = false) => {
          const result = await checkPage(edit, mouse);
          await resultHasFocus(`${name} ${at}`);
          const deadLines = result.note.split('\n').filter((line) => DEAD.test(line) || REFUSED.test(line)).length;
          const line = { ...counts(result.note), ...(deadLines && { Web: deadLines }) };
          const why = `${name} ${at}: ${JSON.stringify(result)}`;
          if (result.state !== 'Blocked') deepEqual(counts(result.state), line, why);
          await shot(name, at);
          return result;
        };

        const allClean = await look('all-clean', (blocks, { layout }) => {
          for (const { id } of blocks.splice(2)) {
            for (const frame of Object.values(layout.frames)) delete frame.places?.[id];
          }
        });
        equal(allClean.state, 'Clean on Web, Email and Terminal', at);
        equal(allClean.note, '');

        const differing = await look('web-clean-others-differ', ([, p1]) => { p1.text = 'Write a paragraph.'; });
        match(differing.state, /^Clean on Web · Email: \d+ differences? from Web · Terminal: \d+$/, at);
        // The first line, the starter words, ends on its Show.
        const words = 'Paragraph “Write a paragraph” still says its starter words. Write your own before you publish.';
        ok(differing.note.startsWith(`${words} Show `), `${at}: ${differing.note}`);

        const dead = await look('web-problem', ([, , , a1]) => { a1.href = '#nowhere'; });
        match(dead.state, /^1 problem on Web · /, at);
        ok(!/Clean on Web/.test(dead.state), `${at}: ${dead.state}`);

        const unbuilt = await look('email-unbuilt', ([, , img]) => { img.src = 'javascript:alert(1)'; });
        match(unbuilt.state, /^1 problem on Web · Email can’t be built/, at);
        // It names the block that stops it, as Show names it.
        match(unbuilt.note, /Email can’t be built until “[^”]+” is fixed/, at);

        const clicked = await look('clicked', ([, p1]) => { p1.text = 'Write a paragraph.'; }, true);
        equal(clicked.state, differing.state, `${at}: a click shows the same result, with its ring`);

        const blocked = await look('blocked', ([h1]) => { h1.level = 3; });
        equal(blocked.state, 'Blocked', at);

        await evaluate(`${q('bp-agility')}.dispatchEvent(new Event('bp-agility:ops'))`);
        await until(() => evaluate(`${q('#proof-state')}.textContent === 'Not checked yet'`), 'an edit: not checked');
        equal(await evaluate(`${q('#proof-status')}.getAttribute('aria-live')`), null, 'Not checked yet is spoken');
        await evaluate(`${q('#proof-status')}.scrollIntoView({ block: 'center' })`);
        await shot('unchecked', at);
      }
    }
  });
