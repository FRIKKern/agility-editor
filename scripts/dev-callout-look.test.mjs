import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { BACKDROP } from '../test-support/look-tab.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { checkExportedCards } from '../test-support/mail-card-export.mjs';
import { mailCopyIn } from '../test-support/mail-frame.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const [TITLE, BODY] = ['Take note', 'Add a key detail before you publish.'];
const SURFACE = (value) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
const CANVAS = '[data-block-id=callout] > div';
const LIVE = '[data-block=callout]';
const MAIL = '#mail-preview [data-slot=agility-mail-stage]';
const TUI = '#tui-preview pre';
const CAPTURES = process.env.AGILITY_CALLOUT_LOOK_CAPTURES;
const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;

/** WCAG contrast between two computed rgb() colours: how far the card's tint stands off the page. */
function contrast(a, b) {
  const luminance = (rgb) => {
    const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map((value) => {
      const c = Number(value) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read().catch(() => undefined);
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

/** A plain paragraph with the callout under it, so the card reads against an ordinary block. */
async function seed(server) {
  const url = new URL('/api/draft', server.url);
  const draft = await fetch(url).then((response) => response.json());
  draft.section.blocks = [{ id: 'p1', type: 'paragraph', text: 'A plain paragraph sits above the note.' },
    { id: 'callout', type: 'callout', title: TITLE, text: BODY }];
  draft.section.layout.frames.wide.places = { p1: { area: [1, 2, 3, 14] }, callout: { area: [3, 2, 6, 14] } };
  draft.section.layout.frames.compact.places = { p1: { area: [1, 1, 3, 9] }, callout: { area: [3, 1, 7, 9] } };
  equal((await fetch(url, { method: 'PUT', body: JSON.stringify(draft) })).status, 200);
}

/** The card as structure and computed look: its markup, tint, accent rule, and whether it sits inside its block. */
const cardRead = (selector) => `(() => {
  const card = ${query(selector)}, style = getComputedStyle(card), box = card.parentElement.getBoundingClientRect();
  const rect = card.getBoundingClientRect(), copy = card.cloneNode(true);
  copy.removeAttribute('data-block');
  return { html: copy.outerHTML, background: style.backgroundColor, rule: style.borderLeftWidth,
    ruleColour: style.borderLeftColor, plain: (${BACKDROP})(card.parentElement),
    startCorners: [style.borderStartStartRadius, style.borderEndStartRadius],
    endCorners: [style.borderStartEndRadius, style.borderEndEndRadius],
    fits: rect.left >= box.left && rect.right <= box.right + 0.5,
    pageFits: document.documentElement.scrollWidth === innerWidth };
})()`;

test('one callout reads as a set-apart note on Web, /live, Email and Terminal, light and dark, 375 and 1280',
  { timeout: 120000, skip: !findChrome() }, async (t) => {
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
      await until(() => evaluate(`location.href === ${JSON.stringify(url)}
        && document.readyState === 'complete' && (${ready})`), Boolean);
      await evaluate(`document.documentElement.dataset.colorScheme = '${theme}';
        const editor = document.querySelector('bp-agility');
        if (editor) editor.scheme = '${theme}';`);
    };
    const capture = async (name, selector, includePrevious = false) => {
      if (!CAPTURES) return;
      const rect = await evaluate(`(() => { const node = ${query(selector)};
        node.scrollIntoView({ block: 'center' }); const r = node.getBoundingClientRect();
        const top = ${includePrevious} ? node.previousElementSibling.getBoundingClientRect().top : r.top;
        return { x: r.left + scrollX, y: top + scrollY, width: r.width, height: r.bottom - top }; })()`);
      const pad = 12, x = Math.max(0, rect.x - pad), y = Math.max(0, rect.y - pad);
      const clip = { x, y, width: rect.width + 2 * pad, height: rect.height + 2 * pad, scale: 1 };
      const shot = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
      await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(shot.data, 'base64'));
    };
    const choose = async (value) => {
      await evaluate(`${query(SURFACE(value))}.scrollIntoView({ block: 'nearest' })`);
      await click(SURFACE(value));
      await until(() => evaluate(`${query('[data-slot=agility-surface-bar] ui-segmented-control')}.value`),
        (surface) => surface === value);
    };

    const results = [];
    for (const width of [375, 1280]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1150, deviceScaleFactor: 1, mobile: false });
      for (const theme of ['light', 'dark']) {
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
        const label = `${width}-${theme}`;
        await open('/', "document.querySelector('bp-agility')?.readOnly === false", theme);
        const canvas = await evaluate(cardRead(CANVAS));
        await capture(`web-${label}`, CANVAS);
        await choose('email');
        // Email starts in light mode even on a dark editor. Switch the frame itself for the dark reading.
        if (theme === 'dark') {
          const on = '#mail-preview [aria-label="Dark-mode checks"] ui-segmented-control-item[value=on]';
          await evaluate(`${query(on)}.click()`);
        }
        // The email draws in a sandboxed frame; a same-origin copy of its document shows how Chrome lays it out.
        const email = await until(() => evaluate(`(async () => { const doc = await ${mailCopyIn()};
          const cell = doc?.querySelector('td[style]');
          if (!cell || doc.querySelector('meta[name=color-scheme]')?.content !== '${theme}') return null;
          const style = doc.defaultView.getComputedStyle(cell), title = cell.querySelector('p > strong').parentNode;
          const previous = cell.parentNode.previousElementSibling.querySelector('td > :last-child');
          const probe = doc.body.appendChild(doc.createElement('div'));
          probe.style.background = 'Canvas';
          const body = doc.defaultView.getComputedStyle(doc.body).backgroundColor;
          const page = body === 'rgba(0, 0, 0, 0)' ? doc.defaultView.getComputedStyle(probe).backgroundColor : body;
          probe.remove();
          return { rule: style.borderLeftWidth, edge: style.borderTopWidth,
            followsText: style.borderLeftColor === style.color, fill: style.backgroundColor, ink: style.color, page,
            margin: doc.defaultView.getComputedStyle(title).marginBlockStart,
            paragraphMargin: doc.defaultView.getComputedStyle(previous).marginBlockEnd,
            gap: title.getBoundingClientRect().top - previous.getBoundingClientRect().bottom,
            title: title.textContent, words: cell.textContent }; })()`), Boolean);
        await capture(`email-${label}`, MAIL);
        await choose('tui');
        const terminal = await until(() => evaluate(`${query(TUI)}?.textContent ?? ''`), (text) => text.includes('▌'));
        await capture(`terminal-${label}`, TUI);
        await choose('web');
        await open('/live', `!!${query(LIVE)}`, theme);
        const live = await evaluate(cardRead(LIVE));
        await capture(`live-${label}`, LIVE);
        await checkExportedCards(evaluate, theme, contrast);
        results.push({ label, canvas, live, email, terminal });
      }
    }

    for (const { label, canvas, live, email, terminal } of results) {
      deepEqual(canvas, live, `${label}: the canvas and /live draw the same card`);
      ok(canvas.background !== canvas.plain && canvas.rule === '4px', `${label}: tinted, with a rule`);
      // Neutral dark's muted token sits under 2 % off its background (1.02:1); the card needs a visible step, as the
      // light card does on warm paper.
      const tint = contrast(canvas.background, canvas.plain);
      ok(tint >= 1.08, `${label}: the tint stands off the page (${tint.toFixed(3)}:1)`);
      ok(canvas.fits && canvas.pageFits, `${label}: ${JSON.stringify(canvas)}`);
      deepEqual(canvas.startCorners, ['0px', '0px'], `${label}: square corners along the rule`);
      ok(canvas.endCorners.every((radius) => parseFloat(radius) > 0), `${label}: rounded corners opposite the rule`);
      // Email sets the card apart as Web does: a soft fill that stands off the page, its accent rule, no hard frame.
      const { margin, paragraphMargin, gap, fill, ink, page, ...cell } = email;
      deepEqual(cell, { rule: '4px', edge: '0px', followsText: true, title: TITLE, words: TITLE + BODY },
        `${label}: the email cell`);
      ok(fill.startsWith('rgb('), `${label}: opaque email card (${fill})`);
      ok(contrast(fill, page) >= 1.08, `${label}: the email card's fill stands off the page (${fill} on ${page})`);
      ok(contrast(fill, ink) >= 7, `${label}: the email card's words on its fill (${ink} on ${fill})`);
      equal(margin, paragraphMargin, `${label}: the callout uses paragraph spacing`);
      ok(gap >= parseFloat(margin) && gap >= 12, `${label}: ${gap}px above the callout`);
      const rows = terminal.split('\n').map((line) => line.slice(4, -2).trimEnd()).filter((row) => row[0] === '▌');
      deepEqual(rows, [`▌ ${TITLE}`, '▌', `▌ ${BODY}`], `${label}: the terminal pane`);
    }
    const [light, dark] = results.filter(({ label }) => label.startsWith('1280'));
    ok(light.email.fill !== dark.email.fill, 'the email tint follows the mail scheme');
    ok(light.canvas.background !== dark.canvas.background, 'the tint follows the theme');
  });
