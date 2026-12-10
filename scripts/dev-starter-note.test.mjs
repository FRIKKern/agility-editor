// The Check page names a block that still carries its template's starter words or link, in headless Chrome against
// the dev server: the Basics Action as inserted is named on a clean proof at 1280 and 375, and the note goes once its
// link text and URL change. Set AGILITY_STARTER_NOTE_CAPTURES to save the note at each width in light and dark.
import { equal, fail, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_STARTER_NOTE_CAPTURES;
const CHECK = '#check [data-slot=button]';
const INSPECTOR = '[data-slot=agility-block-inspector] [data-block-type=action]';
const NOTE = 'Action “Name this link” still says its starter words and links to example.com.';
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;

async function until(read, matches, what, signal) {
  let value;
  for (let attempt = 0; attempt < 600; attempt++) {
    value = await read().catch(() => undefined);
    if (matches(value)) return value;
    await setTimeout(100, undefined, { signal });
  }
  fail(`${what}: ${JSON.stringify(value)}`);
}

test('Check page names an untouched Action and drops the note once its words and link change',
  { timeout: 300000, skip: !findChrome() }, async (t) => {
    const port = await freePort();
    const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally {
        try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
      }
    });
    // Seed the page as "+ Block" → Basics → Action leaves it: the catalogue's template, placed by the same planner.
    const url = new URL('/api/draft', server.url);
    const draft = await fetch(url).then((response) => response.json());
    const { state, blockIds: [id] } = instantiateTemplate('action',
      { section: draft.section, schema: { type: 'document', fields: [] }, doc: {} });
    const put = await fetch(url, { method: 'PUT', body: JSON.stringify({ ...draft, section: state.section }) });
    equal(put.status, 200);
    if (CAPTURES) await mkdir(CAPTURES, { recursive: true });
    pid = await startTestChrome(t, port);
    tab = await openTab(port, { timeoutMs: 60000 });
    const { send, evaluate, click } = tab;
    const ready = (expression, what = expression) => until(() => evaluate(expression), Boolean, what, t.signal);
    const proof = () => evaluate(`({ state: ${q('#proof-state')}.textContent,
      hidden: ${q('#proof-surfaces')}.hidden, note: ${q('#proof-surfaces')}.textContent })`);

    /** Opens the page at `width` in `scheme`, runs Check page and returns the clean proof's note. */
    async function check(width, scheme) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
      await ready(`document.readyState === 'complete' && ${q('bp-agility')}?.readOnly === false
        && !${q('#check')}.hasAttribute('disabled')
        && !${q('[data-slot=agility-surface-parity]')}?.hasAttribute('aria-busy')`, `${width} editor ready`);
      await evaluate(`${q(CHECK)}.scrollIntoView({ block: 'center' })`);
      await click(CHECK);
      const shown = await until(proof, (value) => value && !/^(Unchecked|Checking)/.test(value.state),
        `${width} ${scheme} proof`, t.signal);
      equal(shown.state, 'Clean on Web', `${width} ${scheme}: ${JSON.stringify(shown)}`);
      equal(shown.hidden, false);
      return shown.note;
    }

    const shoot = async (name) => {
      if (!CAPTURES) return;
      await evaluate(`${q('#proof-surfaces')}.scrollIntoView({ block: 'center' })`);
      await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(shot.data, 'base64'));
    };

    const looks = CAPTURES ? [[1280, 'light'], [1280, 'dark'], [375, 'light'], [375, 'dark']]
      : [[1280, 'light'], [375, 'dark']];
    for (const [width, scheme] of looks) {
      const note = await check(width, scheme);
      ok(note.includes(NOTE), `${width} ${scheme}: ${note}`);
      equal(await evaluate('document.documentElement.scrollWidth - innerWidth'), 0, `${width}: no sideways scroll`);
      await shoot(`starter-note-${width}-${scheme}`);
    }

    // The author renames the link and points it somewhere real in the inspector; the saved page is checked again.
    const { rev } = await fetch(url).then((response) => response.json());
    await evaluate(`${q(`[data-block-id=${id}]`)}.scrollIntoView({ block: 'center' })`);
    await click(`[data-block-id=${id}]`);
    await ready(`!${q(INSPECTOR)}.hidden`, 'the action inspector did not open');
    await evaluate(`(() => {
      for (const [name, value] of [['label', 'Plan a visit'], ['href', 'https://trail.example.test/visit']]) {
        const input = ${q(INSPECTOR)}.querySelector('[name=' + name + ']');
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    })()`);
    await click('ui-button[aria-label=Apply] [data-slot=button]');
    const saved = await until(() => fetch(url).then((response) => response.json()), (d) => d?.rev !== rev,
      'Apply did not save', t.signal);
    const action = saved.section.blocks.find((block) => block.id === id);
    equal(`${action.label} ${action.href}`, 'Plan a visit https://trail.example.test/visit');
    const note = await check(375, 'dark');
    ok(!note.includes('starter'), note);
    ok(!note.includes('example.com'), note);
    await shoot('starter-note-gone-375-dark');
  });
