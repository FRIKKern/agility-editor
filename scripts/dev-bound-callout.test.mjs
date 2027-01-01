import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { OPEN_DETAILS } from '../test-support/details.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const FIELD = 'someVeryLongGroupName.anotherLongSectionName.andOneMoreLongSection.aFinalLongFieldName';
const TITLE = 'Take note';
const PLACEHOLDER = `[${FIELD}: no value yet]`;
const NOTE = `Filled from ${FIELD}. Stop filling this block to edit these words here.`;
const SUMMARY = '#field-binding [data-slot=agility-current-binding]';
const BODY = '[data-block-type=callout] textarea[name=body]';
const LOCK = '[data-block-type=callout] ui-field:has(textarea[name=body]) ui-field-description';
const CANVAS = '[data-block-id=callout] > div', SAID = '[data-slot=agility-key-note]';
const LIVE = '[data-block=callout]';
const CAPTURES = process.env.AGILITY_CALLOUT_CAPTURES;

const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;

async function seed(server) {
  const url = new URL('/api/draft', server.url);
  const draft = await fetch(url).then((response) => response.json());
  draft.section.blocks = [{ id: 'callout', type: 'callout', title: TITLE, text: 'Stored words.',
    binding: { field: FIELD } }];
  draft.section.layout.frames.wide.places = { callout: { area: [1, 19, 4, 25] } };
  draft.section.layout.frames.compact.places = { callout: { area: [1, 2, 4, 9] } };
  equal((await fetch(url, { method: 'PUT', body: JSON.stringify(draft) })).status, 200);
}

function cardRead(selector) {
  return `(() => {
    const card = ${query(selector)}, frame = card.parentElement.getBoundingClientRect();
    const body = card.lastElementChild;
    const range = document.createRange();
    range.selectNodeContents(body);
    const lines = [...range.getClientRects()];
    const fits = lines.every((line) => line.left >= frame.left && line.right <= frame.right
      && line.top >= frame.top && line.bottom <= frame.bottom);
    const markup = card.cloneNode(true);
    markup.removeAttribute('data-block');
    return { html: markup.outerHTML, words: body.textContent, count: lines.length, fits,
      pageFits: document.documentElement.scrollWidth === innerWidth };
  })()`;
}

// Count the number of wbrs and find the character at the end of each visual line within the path.
function pathRead(selector, path, copyFrom = selector) {
  return `(() => {
    const root = ${query(selector)};
    const range = document.createRange();
    range.selectNodeContents(${query(copyFrom)});
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    const copied = selection.toString();
    selection.removeAllRanges();
    const text = root.textContent, path = ${JSON.stringify(path)}, start = text.indexOf(path);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const breaks = [];
    let offset = 0, prevTop;
    for (let node; (node = walker.nextNode()); ) {
      for (let i = 0; i < node.length; i += 1, offset += 1) {
        if (offset < start || offset >= start + path.length) continue;
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const { top } = range.getBoundingClientRect();
        if (prevTop !== undefined && prevTop !== top) breaks.push(text[offset - 1]);
        prevTop = top;
      }
    }
    return { text, copied, breaks, wbrs: root.querySelectorAll('wbr').length };
  })()`;
}

test('a bound callout and both binding panels wrap long paths; /live leaves the empty callout out',
  { timeout: 90000, skip: !findChrome() }, async (t) => {
    const port = await freePort();
    const server = await startDevServer(0);
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
    });
    await seed(server);
    if (CAPTURES) await mkdir(CAPTURES, { recursive: true });
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { send, evaluate, click } = tab;

    const open = async (path, ready, theme) => {
      const url = new URL(path, server.url).href;
      equal((await send('Page.navigate', { url })).errorText, undefined);
      const deadline = Date.now() + 15000;
      while (!(await evaluate(`location.href === ${JSON.stringify(url)}
        && document.readyState === 'complete' && (${ready})`).catch(() => false))) {
        if (Date.now() >= deadline) throw new Error(`Page did not finish loading: ${path}`);
        await setTimeout(50);
      }
      await evaluate(`document.documentElement.dataset.colorScheme = '${theme}';
        const editor = document.querySelector('bp-agility');
        if (editor) editor.scheme = '${theme}';`);
    };
    const capture = async (name) => {
      if (!CAPTURES) return;
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(shot.data, 'base64'));
    };
    const ax = async (selector, role) => {
      const { result: { objectId } } = await send('Runtime.evaluate', { expression: query(selector) });
      const { nodes } = await send('Accessibility.queryAXTree', { objectId, role });
      return nodes.filter(({ ignored }) => !ignored);
    };

    const results = [];
    for (const width of [375, 1280]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1150, deviceScaleFactor: 1, mobile: false });
      for (const theme of ['light', 'dark']) {
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
        const label = `${width}-${theme}`;
        await open('/', "document.querySelector('bp-agility')?.readOnly === false", theme);
        equal(await evaluate('innerWidth'), width);
        const canvas = await evaluate(cardRead(CANVAS));
        await capture(`canvas-${label}`);

        await click(`${CANVAS} strong`);
        const named = `${query(`${SUMMARY} > span:nth-child(3)`)}?.textContent === ${JSON.stringify(` ${FIELD}`)}`;
        for (const end = Date.now() + 5000; !(await evaluate(named)) && Date.now() < end;) await setTimeout(50);
        const summary = await evaluate(pathRead(`${SUMMARY} > span:nth-child(3)`, FIELD, SUMMARY));
        // With the panel's form closed the bar says why the words can't be changed, as the author tries to.
        await evaluate(`${query(`${CANVAS} strong`)}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
        const told = await evaluate(`[${query(SAID)}.checkVisibility(), ${query(SAID)}.textContent]`);
        await evaluate(OPEN_DETAILS);
        const lock = await evaluate(pathRead(LOCK, FIELD));
        const spoken = (await ax(SUMMARY, 'StaticText')).map(({ name }) => name?.value).join('');
        const control = (await ax(BODY, 'textbox')).map(({ name, description }) => [name?.value, description?.value]);
        const panelsFit = await evaluate('document.documentElement.scrollWidth === innerWidth');
        await capture(`panels-${label}`);

        // The callout is the only block. Readers see the page's empty message until the field has a value.
        await open('/live', `!!${query('main[data-live] [data-live-empty]')}`, theme);
        const live = await evaluate(`({ marked: !!${query(LIVE)}, words: document.body.innerText.trim() })`);
        await capture(`live-${label}`);
        results.push({ label, canvas, live, summary, told, lock, spoken, control, panelsFit });
      }
    }

    for (const { label, canvas, live, summary, told, lock, spoken, control, panelsFit } of results) {
      equal(canvas.words, PLACEHOLDER, label);
      ok(canvas.count > 1 && canvas.fits && canvas.pageFits, `${label}: ${JSON.stringify(canvas)}`);
      deepEqual(live, { marked: false, words: 'This page has nothing to show yet.' }, label);
      ok(panelsFit, `${label}: binding panels fit the page`);
      equal(summary.text, ` ${FIELD}`, label);
      equal(summary.copied, `${TITLE} — filled from ${FIELD}`, label);
      deepEqual(told, [true, `Filled from ${FIELD}: edit the field, not the canvas`], label);
      equal(lock.text, NOTE, label);
      equal(lock.copied, NOTE, label);
      for (const [read, path] of [[summary, FIELD], [lock, FIELD]]) {
        equal(read.wbrs, path.split('.').length - 1, label);
        // The panel's note has room for the whole path on a line of its own in the wide window.
        const whole = read === lock && label.startsWith('1280');
        ok((whole || read.breaks.length > 0) && read.breaks.every((after) => after === '.'),
          `${label}: ${JSON.stringify(read)}`);
      }
      equal(spoken, `${TITLE} — filled from ${FIELD}`, label);
      deepEqual(control, [['Body', NOTE]], label);
    }
  });
