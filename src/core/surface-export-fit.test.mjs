// What can stop a Terminal export from fitting: an atomic row such as a field badge, never a block id, which no pane
// draws.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSurfaceExport } from './surface-export.js';

const low = 16;
const high = 240;
const KEY = `trail.${'name'.repeat(10)}`;

/** @param {object[]} [extra] */
function page(extra = []) {
  return /** @type {any} */ ({
    id: 'trail', type: 'section',
    blocks: [
      { id: 'start', type: 'heading', level: 1, heading: 'Trail guide', binding: { field: KEY } },
      { id: 'intro', type: 'paragraph', text: 'Cross at the bridge.' },
      { id: 'route', type: 'action', href: '/route', label: 'Open route' },
      ...extra,
    ],
    layout: {
      mode: 'place', grid: { row: 'token:row.s', gap: 'token:gap.s' }, relations: [{ rel: 'lead', block: 'start' }],
      frames: { wide: { cols: 4, ref: true, places: {
        start: { area: [1, 1, 2, 5] }, intro: { area: [2, 1, 3, 5] }, route: { area: [3, 1, 4, 5] },
      } }, compact: { cols: 2 } },
    },
  });
}

/** @param {number} [cols] @param {string} [title] */
const options = (cols, title = 'Trail name') => ({
  doc: { trail: { ['name'.repeat(10)]: 'Walk & explore' } },
  schema: { type: 'page', fields: [{ name: KEY, type: 'string', title }] },
  emailTheme: { ink: [high, high, high], paper: [low, low, low] },
  ...(cols && { tui: { cols } }),
});

test('rejects an unsafe mail URL and a terminal pane that cannot fit its field badge', () => {
  const input = page();
  input.blocks[2].href = 'file:///preview';
  const { ok, email, tui } = buildSurfaceExport(input, /** @type {any} */ (options(40, '\u001b')));
  assert.deepEqual([ok, email.html, tui.frame], [false, null, null]);
  assert.deepEqual(email.findings.map(({ code }) => code), ['mail-url']);
  assert.match(tui.findings[0].message, /cannot fit/);
});

test('a block id too long for a terminal row is never drawn, so it never stops the export', () => {
  const id = 'note'.repeat(30);
  const { ok, tui } = buildSurfaceExport(page([{ id, type: 'paragraph', text: 'A long ID' }]),
    /** @type {any} */ (options()));
  assert.equal(ok, true);
  assert.match(tui.frame, /A long ID/);
  assert.match(tui.frame, /\[field: Trail name\]/);
  assert.ok(!tui.frame.includes(KEY));
  assert.ok(!tui.frame.includes('notenote'));
});

test('wraps the cleaned, shortened field title at 40 columns', () => {
  const title = 'Trail\u001b\u202e' + 'name '.repeat(8) + 'end';
  const { ok, tui } = buildSurfaceExport(page(), /** @type {any} */ (options(40, title)));
  assert.equal(ok, true);
  const rows = tui.frame.split('\n').map((line) => line.slice(4, -2).trimEnd());
  const at = rows.findIndex((row) => row.startsWith('[field: '));
  assert.deepEqual(rows.slice(at, at + 2), ['[field: Trail name name name', '  name name name name name…]']);
  assert.ok(!tui.frame.includes(KEY));
});

test('exports a form intro that starts with a destination arrow as detail', () => {
  const input = page([{ id: 'feedback', type: 'form', title: 'Feedback', intro: '→ Tell us about the trail.',
    questions: [{ prompt: 'How was the walk?' }], submit: 'Send feedback' }]);
  const { ok, tui } = buildSurfaceExport(input, /** @type {any} */ (options(40)));
  assert.deepEqual(tui.findings, []);
  assert.equal(ok, true);
  assert.match(tui.frame, /→ Tell us about the trail\./u);
  assert.match(tui.frame, /How was the walk\? \[ — \]/u);
  assert.match(tui.frame, /\[ Send feedback \]/u);
});
