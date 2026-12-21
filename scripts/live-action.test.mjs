import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderCanvas } from '../src/canvas/grid.js';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { createSurfaceParity, surfaceParity } from '../src/chrome/surface-parity-checks.js';
import { proofNoteText } from '../src/chrome/surface-parity-words.js';
import { readerState } from '../src/model/bound-display.js';
import { createM1Page } from '../src/model/m1-page.js';
import { renderTuiFrame, validateTuiFrame } from '../src/ops/tui-render.js';
import { startDevServer } from './dev.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const ACTION = '[data-slot="agility-action"]';

test('the canvas, live page and Terminal agree on usable action destinations', async (t) => {
  const server = await startDevServer(0);
  t.after(() => server.close());
  const { window } = new JSDOM('<main></main>');
  t.after(() => window.close());
  const canvas = window.document.querySelector('main');
  const section = createM1Page();
  const block = section.blocks.find(({ type }) => type === 'action');
  section.blocks[0].anchor = { slug: 'chapter' };
  const sectionTop = `#${section.id}`;
  /** @type {Array<[href: unknown, destination: string, pageTop?: boolean]>} */
  const cases = [
    ['', ''],
    ['  ', ''],
    [undefined, ''],
    ['#', '#', true],
    [sectionTop, sectionTop, true],
    ['#chapter', '#chapter'],
    ['/guide', '/guide'],
    ['/a%20b', '/a%20b'],
    ['https://example.test/guide?a=1&b=2', 'https://example.test/guide?a=1&b=2'],
    [' /guide ', ''],
    ['https:///x', ''],
    ['/a\x9btrail', ''],
    ['/a b', ''],
    ['//example.test/guide', ''],
    ['javascript:alert(1)', ''],
    ['mailto:team@example.test', 'mailto:team@example.test'],
    ['mailto:team@example.test?subject=Trail%20map', 'mailto:team@example.test?subject=Trail%20map'],
    ['tel:+47-123-45-678', 'tel:+47-123-45-678'],
    ['mailto:', ''],
    ['mailto:team', ''],
    ['mailto:team@example.test?attach=/etc/passwd', ''],
    ['mailto:team@example.test?subject=Hi%0D%0Abcc:x@example.test', ''],
    ['tel:12', ''],
    ['tel:call-me', ''],
    ['data:text/html,hello', ''],
  ];
  const parser = new window.DOMParser();
  for (const [href, destination, pageTop] of cases) {
    block.href = href;
    const input = JSON.stringify(href) ?? 'undefined';
    const saved = await fetch(new URL('/api/draft', server.url), {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ section }),
    });
    equal(saved.status, 200, input);
    await saved.json();

    const live = await fetch(new URL('/live', server.url));
    ok(live.ok, input);
    const document = parser.parseFromString(await live.text(), 'text/html');
    renderCanvas(canvas, section, 'wide', { selected: [], lifted: null });
    const action = canvas.querySelector(ACTION);
    equal(action.getAttribute('href'), destination || null, `Canvas: ${input}`);
    equal(document.querySelector(ACTION)?.getAttribute('href'), destination || undefined, `Live: ${input}`);

    const { id, type } = block;
    if (!destination) {
      const shown = readerState(section);
      const parity = createSurfaceParity(section)();
      const empty = typeof href !== 'string' || !href.trim();
      const hint = empty ? 'No URL yet' : 'Invalid URL';
      equal(action.nextElementSibling.textContent, hint);
      equal(action.parentElement.getAttribute('aria-description'), hint);
      ok(!shown.section.blocks.some((block) => block.id === id));
      const message = hint + '. Readers won’t see it.';
      for (const result of [parity.email, parity.tui]) {
        deepEqual(result.differences.find(({ blockId }) => blockId === id), { blockId: id, message, fix: 'href' });
      }
      const reason = empty ? 'has no URL yet' : 'has an invalid URL';
      ok(proofNoteText(parity, 80).startsWith(`Action “Return to the top” ${reason}. Readers won’t see it.`));
      const { html } = inspectSection(shown.section, shown.context, shown.section.blocks, shown.gaps);
      const email = parser.parseFromString(html, 'text/html');
      equal(email.querySelector(`[data-block-id="${id}"]`), null);
      ok(email.querySelector('[data-block-id="h1"]'), 'a missing URL does not suppress the rest of Email');
      continue;
    }
    equal(action.parentElement.getAttribute('aria-description'), null);
    const frame = renderTuiFrame([{ id, block }], { sectionId: section.id });
    const terminalDestination = pageTop ? 'top of page' : destination;
    deepEqual(validateTuiFrame(frame, 80, { blocks: [{ id, type, destination: terminalDestination }] }), [],
      `Terminal: ${input}`);
    deepEqual(surfaceParity({ id: section.id, type: 'section', blocks: [section.blocks[0], block] }).tui,
      { state: 'matches', differences: [] }, `Parity: ${input}`);

    const { html, findings } = inspectSection(section, undefined, section.blocks);
    const row = parser.parseFromString(html, 'text/html').querySelector(`td[data-block-id="${id}"]`);
    ok(row, `Email keeps the action row: ${input}`);
    const emailHref = pageTop ? '#' : destination.startsWith('/') ? null : destination;
    equal(row.querySelector('a')?.getAttribute('href') ?? null, emailHref, `Email: ${input}`);
    if (destination.startsWith('/')) {
      equal(row.textContent, block.label, `Email keeps the action words: ${input}`);
      ok(findings.some(({ blockId, message }) =>
        blockId === id && message === `Links to ${destination}, which only works on the website. Sent as plain text.`));
    }
    if (pageTop) {
      equal(row.textContent, block.label, `Email keeps the action label: ${input}`);
      deepEqual(findings.filter(({ blockId }) => blockId === id), [{
        blockId: id, message: 'Links to the top of this email. Some mail apps ignore links within a message.',
      }], `Email explains the new destination: ${input}`);
    }
  }
});
