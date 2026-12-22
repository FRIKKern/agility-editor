// The start page with a Form group from the palette passes Check page. Publish request waits for the form's starter
// words, and opens once they are written over. The canvas draws the
// line under the form's Submit that /live shows, so the proof measures the same words at all 5 widths. Checked at
// 1280 and 390, light and dark, as added (no questions yet) and with questions filled in. With AGILITY_EVIDENCE_DIR
// set it saves <what>-<width>-<scheme>.png there.
import { equal, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const DIR = process.env.AGILITY_EVIDENCE_DIR;
const ID = 'form-group-form-1';
const WEB = `bp-agility [data-block-id=${ID}]`;
const PREVIEW = 'This form is a preview and can’t be sent yet: nothing collects its answers.';
const CHECK = '#check [data-slot=button]';
const PUBLISH = 'ui-button[aria-label="Publish request"] [data-slot=button]';
const TRIGGER = 'ui-popover[data-slot=agility-block-popover]:defined ui-popover-trigger:defined button';
const TEMPLATE = 'li[data-template-id=form-group] [data-slot=button]';
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
const READY = `document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly === false
  && !${q('[data-slot=agility-surface-parity]')}?.hasAttribute('aria-busy')`;

test('the start page with a Form group passes Check page, and Publish request opens once it has words',
  { skip: !findChrome(), timeout: 300000 }, async (t) => {
    const port = await freePort();
    const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally {
        try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
      }
    });
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { evaluate, send, click } = tab;
    const until = async (/** @type {string} */ condition, /** @type {string} */ what) => {
      for (let i = 0; i < 1500; i++) {
        if (await evaluate(condition).catch(() => false)) return;
        await pause(40);
      }
      throw new Error(`Timed out: ${what}`);
    };
    const words = (/** @type {string} */ selector) => evaluate(`${q(selector)}?.textContent.trim() ?? ''`);
    const shot = async (/** @type {string} */ what) => {
      if (!DIR) return;
      await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(DIR, `${what}.png`), Buffer.from(data, 'base64'));
    };
    const open = async (/** @type {number} */ width, /** @type {string} */ scheme) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
      await until(READY, `${width} ${scheme}: editor ready`);
      await evaluate(`document.documentElement.dataset.colorScheme = '${scheme}';
        document.querySelector('bp-agility').scheme = '${scheme}';`);
    };
    const press = async (/** @type {string} */ selector) => {
      await evaluate(`${q(selector)}.scrollIntoView({ block: 'center' })`);
      await click(selector);
    };
    const check = async (/** @type {string} */ at, /** @type {string} */ name, waits = false) => {
      await press(CHECK);
      await until(`/^(Blocked|Clean)/.test(${q('#proof-state')}?.textContent ?? '')`, `${at}: Check page ends`);
      const [state, summary] = [await words('#proof-state'), await words('#proof-summary')];
      t.diagnostic(`${at}: ${state} · ${summary}`);
      await shot(name);
      ok(state.startsWith('Clean'), `${at}: Check page passes, not "${state} · ${summary}"`);
      ok(summary.startsWith('The live page matches the canvas at all 5 widths.'), `${at}: ${summary}`);
      const note = `${q('[data-slot=agility-publish] small')}.textContent`;
      await (waits ? until(`${note} === 'Starter words in 1 block'`, `${at}: Publish request waits`)
        : until(`${q(PUBLISH)}.getAttribute('aria-disabled') !== 'true'`, `${at}: Publish request opens`));
    };

    // The start page, then "+ Block → Form group", as an author adds it.
    equal((await fetch(new URL('/api/reset', server.url), { method: 'POST' })).status, 200);
    await open(1280, 'light');
    // The saved draft comparison and font load can move the palette trigger before Chrome dispatches its click.
    await until(`(async () => {
      const status = ${q('[data-slot=agility-surface-parity] [data-surface=tui]')}?.dataset.parity;
      if (!status || status === 'unchecked') return false;
      await document.fonts.ready;
      const button = ${q(TRIGGER)};
      if (button?.getAttribute('aria-expanded') !== 'false') return false;
      const { x, y, width, height } = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    })()`, 'the palette trigger');
    await press(TRIGGER);
    await until(`!!${q(TEMPLATE)}?.getClientRects().length`, 'Form group in the palette');
    await press(TEMPLATE);
    const draftUrl = new URL('/api/draft', server.url);
    const draft = () => fetch(draftUrl).then((response) => response.json());
    let saved;
    for (let i = 0; i < 300 && !saved?.section.blocks.some(({ id }) => id === ID); i++) {
      saved = await draft();
      await pause(50);
    }
    ok(saved?.section.blocks.some(({ id }) => id === ID), 'the Form group is saved');

    for (const [width, scheme] of /** @type {const} */ ([[1280, 'light'], [390, 'light'], [390, 'dark']])) {
      const at = `${width} ${scheme}`;
      await open(width, scheme);
      await evaluate(`${q(WEB)}.scrollIntoView({ block: 'center' })`);
      await shot(`form-${width}-${scheme}`);
      await check(`${at}, as added`, `checked-${width}-${scheme}`, true);
    }

    await until(`${q(WEB)}?.textContent.includes(${JSON.stringify(PREVIEW)})`, 'the canvas says what /live says');

    // The author's questions keep the canvas and /live in step.
    saved = await draft();
    Object.assign(saved.section.blocks.find(({ id }) => id === ID), {
      title: 'Trail day RSVP', intro: 'Tell us if you can come.', submit: { label: 'Send RSVP' },
      questions: [
        { id: 'q1', type: 'text', prompt: 'Your name' },
        { id: 'q2', type: 'yesno', prompt: 'Will you come?' },
        { id: 'q3', type: 'single', prompt: 'Meal', options: ['Fish', 'Vegetarian'] },
      ],
    });
    equal((await fetch(draftUrl, { method: 'PUT', body: JSON.stringify(saved) })).status, 200);
    for (const scheme of ['light', 'dark']) {
      await open(390, scheme);
      await evaluate(`${q(WEB)}.scrollIntoView({ block: 'center' })`);
      await shot(`questions-390-${scheme}`);
      await check(`390 ${scheme}, with questions`, `questions-checked-390-${scheme}`);
    }
  });
