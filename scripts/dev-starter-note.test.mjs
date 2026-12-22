// The Check page names blocks that still carry their template's starter words or link, in headless Chrome against
// the dev server, at 1280 and 390 in light and dark: none on the starting page, a sentence each for one Action and a
// Hero's three blocks, one sentence for a Hero and a Metric strip; the note goes once the Action's link text and URL
// change. Check page works from the keyboard, and the Image basic starts with no caption on canvas and in the
// inspector. Set AGILITY_STARTER_NOTE_CAPTURES to a folder to save each look there as <what>-<width>-<scheme>.png.
import { equal, fail, match, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort, pressWhenStill } from '../test-support/chrome-env.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_STARTER_NOTE_CAPTURES;
const CHECK = '#check [data-slot=button]';
const INSPECTOR = '[data-slot=agility-block-inspector]';
const EMPTY = { schema: { type: 'document', fields: [] }, doc: {} };
const ACTION = 'Action “Name this link” still says its starter words and links to example.com.';
const HERO = ['Heading “Introduce your page” still says its starter words.',
  'Paragraph “Explain what readers will find here” still says its starter words.', ACTION];
const MANY = '6 blocks still have their starter words: Heading “Introduce your page”, Paragraph “Explain what readers '
  + 'will find here”, Action “Name this link” (also links to example.com), Metric “00%”, Metric “00 min”, '
  + 'Metric “00 h”.';
const LOOKS = [[1280, 'light'], [1280, 'dark'], [390, 'light'], [390, 'dark']];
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

test('Check page names starter blocks one by one up to three, then in one sentence, and drops them once changed',
  { timeout: 600000, skip: !findChrome() }, async (t) => {
    const port = await freePort();
    const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally {
        try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
      }
    });
    const url = new URL('/api/draft', server.url);
    const get = () => fetch(url).then((response) => response.json());
    const start = await get();
    /** Saves the starting page with these templates added as "+ Block" adds them, by the same planner. */
    const seed = async (/** @type {string[]} */ ids) => {
      let { section } = start;
      for (const id of ids) section = instantiateTemplate(id, { section, ...EMPTY }).state.section;
      const put = await fetch(url, { method: 'PUT', body: JSON.stringify({ ...(await get()), section }) });
      equal(put.status, 200);
    };
    if (CAPTURES) await mkdir(CAPTURES, { recursive: true });
    pid = await startTestChrome(t, port);
    tab = await openTab(port, { timeoutMs: 60000 });
    const { send, evaluate, click, key } = tab;
    const ready = (expression, what = expression) => until(() => evaluate(expression), Boolean, what, t.signal);
    const proof = () => evaluate(`({ state: ${q('#proof-state')}.textContent,
      hidden: ${q('#proof-surfaces')}.hidden, note: ${q('#proof-surfaces')}.textContent })`);
    const shoot = async (/** @type {string} */ name, /** @type {string} */ selector) => {
      if (!CAPTURES) return;
      await evaluate(`${q(selector)}.scrollIntoView({ block: 'center' })`);
      await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(shot.data, 'base64'));
    };

    /** Opens the page at `width` in `scheme`, ready to edit. */
    async function open(width, scheme) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
      await ready(`document.readyState === 'complete' && ${q('bp-agility')}?.readOnly === false
        && !${q('#check')}.hasAttribute('disabled')
        && !${q('[data-slot=agility-surface-parity]')}?.hasAttribute('aria-busy')`, `${width} editor ready`);
      equal(await evaluate('document.documentElement.scrollWidth - innerWidth'), 0, `${width}: no sideways scroll`);
    }

    /** Runs Check page with a click, or from the keyboard, and returns the clean proof's note. */
    async function check(width, scheme, { keyboard = false } = {}) {
      await evaluate(`${q(CHECK)}.scrollIntoView({ block: 'center' })`);
      if (keyboard) {
        // From More, Tab reaches Check page and Enter runs it.
        await evaluate(`${q('#more ui-popover-trigger button')}.focus()`);
        await key('Tab');
        ok(await evaluate(`document.activeElement === ${q(CHECK)}`), `${width}: Tab reaches Check page`);
        const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
        await send('Input.dispatchKeyEvent', { type: 'keyDown', ...enter, text: '\r' });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter });
      } else await click(CHECK);
      const shown = await until(proof, (value) => value && !/^(Not checked yet|Checking)/.test(value.state),
        `${width} ${scheme} proof`, t.signal);
      match(shown.state, /^Clean on Web\b(?!.*, with gaps)/, `${width} ${scheme}: ${JSON.stringify(shown)}`);
      equal(shown.hidden, false);
      equal(await evaluate('document.documentElement.scrollWidth - innerWidth'), 0, `${width}: no sideways scroll`);
      return shown.note;
    }

    // No starter blocks: no starter sentence. Check page runs from the keyboard and moves focus to its result, the
    // proof's status, which holds the note.
    await seed([]);
    for (const [width, scheme] of LOOKS) {
      await open(width, scheme);
      const note = await check(width, scheme, { keyboard: true });
      ok(!/starter|example\.com/.test(note), `${width} ${scheme}: ${note}`);
      ok(await evaluate(`document.activeElement.id === 'proof-status'`), `${width}: focus moves to the result`);
      ok(await evaluate(`!!${q('#proof-surfaces')}.closest('[role=status]')`), 'the note is in a status region');
      await shoot(`note-none-${width}-${scheme}`, '#proof-surfaces');
    }

    for (const [what, ids, words] of /** @type {const} */ ([
      ['1', ['action'], [ACTION]], ['3', ['hero'], HERO], ['6', ['hero', 'metric-strip'], [MANY]],
    ])) {
      await seed([...ids]);
      for (const [width, scheme] of LOOKS) {
        await open(width, scheme);
        const note = await check(width, scheme);
        const said = `${words.join('\n')} Write your own before you publish.`;
        // Each line that names one block ends on its Show; the words are the same without them.
        ok(note.replace(/ ?Show [^\n]*/g, '').includes(said), `${what} at ${width} ${scheme}: ${note}`);
        const shows = note.split('\n').filter((line) => /still says .* Show \S/.test(line)).length;
        equal(shows, what === '6' ? 0 : words.length, `${what} at ${width} ${scheme}: ${note}`);
        await shoot(`note-${what}-${width}-${scheme}`, '#proof-surfaces');
      }
    }

    // The author renames the Action and points it somewhere real in the inspector; the saved page is checked again.
    await seed(['action']);
    await open(390, 'dark');
    const id = 'action-block-1';
    const { rev } = await get();
    await evaluate(`${q(`[data-block-id=${id}]`)}.scrollIntoView({ block: 'center' })`);
    await click(`[data-block-id=${id}]`);
    const fields = `${INSPECTOR} [data-block-type=action]`;
    await ready(`!${q(fields)}.hidden`, 'the action inspector did not open');
    await evaluate(`(() => {
      for (const [name, value] of [['label', 'Plan a visit'], ['href', 'https://trail.example.test/visit']]) {
        const input = ${q(fields)}.querySelector('[name=' + name + ']');
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    })()`);
    // The sheet refits to the edited fields a frame later (inspector-sheet-room.js), which can move Apply: a press
    // measured before then lands on the control under it. Press Apply once it holds still for two frames.
    await pressWhenStill(tab, 'ui-button[aria-label=Apply] [data-slot=button]', { name: 'Apply' });
    const saved = await until(get, (d) => d?.rev !== rev, 'Apply did not save', t.signal);
    const action = saved.section.blocks.find((block) => block.id === id);
    equal(`${action.label} ${action.href}`, 'Plan a visit https://trail.example.test/visit');
    for (const [width, scheme] of LOOKS) {
      await open(width, scheme);
      const note = await check(width, scheme);
      ok(!/starter|example\.com/.test(note), `${width} ${scheme}: ${note}`);
      await shoot(`note-gone-${width}-${scheme}`, '#proof-surfaces');
    }

    // The Image basic starts with no caption: the canvas says "No image yet", the inspector's Caption is empty, and
    // the note names it once, as an image readers miss.
    await seed(['image']);
    const figure = '[data-block-id=image-block-1]';
    for (const [width, scheme] of LOOKS) {
      await open(width, scheme);
      equal((await get()).section.blocks.find((block) => block.id === 'image-block-1').caption, '');
      ok((await evaluate(`${q(figure)}.innerText`)).includes('No image yet'), `${width}: canvas words`);
      await shoot(`image-canvas-${width}-${scheme}`, figure);
      await evaluate(`${q(figure)}.scrollIntoView({ block: 'center' })`);
      await click(figure);
      const caption = `${INSPECTOR} [data-block-type=figure] [name=caption]`;
      await ready(`${q(caption)}?.checkVisibility()`, `${width}: the image inspector did not open`);
      equal(await evaluate(`${q(caption)}.value`), '', `${width}: the Caption starts empty`);
      await shoot(`image-inspector-${width}-${scheme}`, caption);
      const note = await check(width, scheme);
      ok(note.startsWith('An image has no picture yet.') && !/starter/.test(note), `${width} ${scheme}: ${note}`);
    }
  });
