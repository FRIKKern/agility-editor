// Check page on filled blocks, in real Chrome over the dev server's own live page: a filled block is measured with its
// field's words at every width, and it is judged exactly as the same words typed into the block. So each fault below
// is caught whether the words come from a field or not, and a canvas with other words than the live page never passes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer, prove } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const WIDTHS = [320, 480, 768, 1280, 1440], skip = !findChrome();
const FULL = { wide: [1, 1, 2, 13], compact: [1, 1, 2, 9] };
const at = (row, area = FULL) => ({ wide: [row, area.wide[1], row + 1, area.wide[3]],
  compact: [row, area.compact[1], row + 1, area.compact[3]] });
const HEAD = { id: 'title', type: 'heading', level: 1, heading: 'Harbour notes' };
const LEAD = { id: 'lead', type: 'paragraph', text: 'The first boats leave at six.' };
/** The words of a block, and the block filled with them. */
const KEYS = { heading: 'heading', paragraph: 'text', quote: 'text', callout: 'text', action: 'href' };
const TYPES = { action: 'url' };
/** @type {any} */ let server;
/** @type {number} */ let port;

/** The page's verdict: the blocks as given, or each filled from a field that holds its words. */
async function check(blocks, places, filled, canvasValues = undefined) {
  const url = new URL('/api/draft', server.url), draft = await (await fetch(url)).json();
  const fields = [], values = {};
  draft.section.blocks = blocks.map((block) => {
    if (!filled) return block;
    const key = KEYS[block.type], type = TYPES[block.type] ?? 'string';
    fields.push({ name: block.id, title: `Field ${block.id}`, type });
    if (block[key] !== undefined) values[block.id] = block[key];
    const mode = ['quote', 'callout'].includes(block.type) ? { mode: 'text' } : {};
    return { ...block, [key]: 'Old words the field replaces', binding: { field: block.id, ...mode } };
  });
  delete draft.section.layout.article;
  for (const frame of ['wide', 'compact']) {
    draft.section.layout.frames[frame].places = Object.fromEntries(
      blocks.map(({ id }, i) => [id, { area: places[i][frame] }]));
  }
  const saved = await fetch(url, { method: 'PUT', body: JSON.stringify({ ...draft, fields, values }) });
  assert.equal(saved.status, 200, await saved.clone().text());
  const now = await saved.json();
  const result = await prove(server.url.replace(/\/$/, ''),
    canvasValues ? { ...now, values: { ...now.values, ...canvasValues } } : now, undefined, port);
  return { status: result.bundle.status, widths: result.bundle.diffs.map(({ width }) => width).sort((a, b) => a - b),
    laws: result.bundle.laws.filter(({ status }) => status === 'fail').map(({ id }) => id),
    findings: result.findings, words: result.bundle.outline.map(({ text }) => text),
    omitted: result.omitted, warnings: result.headingWarnings };
}

const PAGE = [HEAD, LEAD, { id: 'quote', type: 'quote', text: 'The sea sets the clock.', attribution: 'Ada' },
  { id: 'coat', type: 'callout', title: 'Cold mornings', text: 'Bring a coat.' },
  { id: 'boats', type: 'action', label: 'See the boats', href: '#' }];

const NARROW = { wide: [1, 1, 2, 13], compact: [1, 1, 2, 2] };
/** @type {[string, any[], any[], string, number[]][]} */
const FAULTS = [
  ['words too wide for their place on a phone', [HEAD, { ...LEAD, text: 'Harbourmaster’s announcements' }],
    [at(1), at(2, NARROW)], 'clipped-text', [320]],
  ['a block hidden behind another on a phone', [HEAD, LEAD],
    [at(1), { wide: at(2).wide, compact: at(1).compact }], 'overlap', [320, 480]],
  ['a title with no letters in it', [{ ...HEAD, heading: '—' }, LEAD], [at(1), at(2)], 'empty-heading', []],
  ['a heading that skips a level', [HEAD, { ...HEAD, id: 'sub', level: 3, heading: 'At night' }],
    [at(1), at(2)], 'skipped-heading-level', []],
];

test('Check page on blocks filled from a field', { skip, timeout: 600000 }, async (t) => {
  /** @type {number | undefined} */ let pid;
  server = await startDevServer(0);
  port = await freePort();
  t.after(async () => {
    try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
  });
  pid = await startTestChrome(t, port);

  const blocks = PAGE;
  const types = blocks.map(({ type }) => type).join(', ');
  await t.test(`filled and clean at all five widths: ${types}`, { timeout: 60000 }, async () => {
    const typed = await check(blocks, blocks.map((_, i) => at(i + 1)), false);
    const filled = await check(blocks, blocks.map((_, i) => at(i + 1)), true);
    assert.deepEqual([typed.status, typed.widths], ['pass', WIDTHS]);
    assert.deepEqual(filled, typed, 'the same verdict as for the same words typed into the block');
  });

  for (const [name, blocks, places, law, widths] of FAULTS) {
    await t.test(`still caught in a filled block: ${name}`, { timeout: 60000 }, async (each) => {
      const typed = await check(blocks, places, false), filled = await check(blocks, places, true);
      each.diagnostic(`${name}: typed ${typed.laws}; filled ${filled.laws}`);
      assert.equal(filled.status, 'fail');
      assert.ok(filled.laws.includes(law), `${law} in ${filled.laws}`);
      const found = filled.findings.find((finding) => finding.law === law);
      for (const width of widths) assert.ok(found?.widths.includes(width), `${law} at ${width}`);
    });
    await t.test(`judged as the same words typed in: ${name}`, { timeout: 60000 }, async () => {
      assert.deepEqual(await check(blocks, places, true), await check(blocks, places, false));
    });
  }

  await t.test('a title filled from an empty field is still reported as missing', { timeout: 60000 }, async () => {
    const { heading: _, ...bare } = HEAD;
    const { omitted, warnings, words } = await check([bare, LEAD], [at(1), at(2)], true);
    assert.deepEqual([omitted, words], [1, []]);
    assert.match(warnings.join(), /Field title has no value yet, so the live page has no heading/);
  });

  await t.test('a canvas that shows other words than the live page never passes', { timeout: 60000 }, async (each) => {
    const wrong = await check([HEAD, LEAD], [at(1), at(2)], true, { lead: 'Words only the canvas has.' });
    each.diagnostic(JSON.stringify(wrong.findings));
    assert.deepEqual([wrong.status, wrong.widths], ['fail', []], 'no width counts as measured');
    assert.ok(wrong.laws.includes('incomplete'));
    assert.deepEqual(wrong.findings.filter(({ law }) => law === 'incomplete'),
      [{ law: 'incomplete', reason: 'text-mismatch', blockId: 'lead', widths: WIDTHS }], 'it names the block');
  });

  await t.test('and the check names the block with the other words', { timeout: 60000 }, async () => {
    const { findings } = await check([HEAD, LEAD], [at(1), at(2)], true, { lead: 'Words only the canvas has.' });
    assert.deepEqual(findings.filter(({ law }) => law === 'incomplete'),
      [{ law: 'incomplete', reason: 'text-mismatch', blockId: 'lead', widths: WIDTHS }]);
  });
});
