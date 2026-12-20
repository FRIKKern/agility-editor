// M5.2. Read the final Markdown against the pinned CI evidence plus fresh block comparisons. Mutate the report,
// the actual reference and the final table separately. No browser, pixel parity or upstream toolchain rerun.
// node --test judge/m5-heatmap.test.mjs prints the table. GitHub Actions also shows it in the run summary.
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { randomInt } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { heatmap, renderChecks } from './lib/m5-heatmap.mjs';
import { loadPack } from './lib/m5-pack.mjs';

const pack = await loadPack();
const output = heatmap(pack);
const inline = ['cards', 'chart', 'diff', 'duel', 'filetree', 'heatmap', 'lineage', 'notes', 'pipeline',
  'stat-grid', 'stat', 'stats'];
const host = ['api-endpoint', 'asciicast', 'bar-chart', 'code-tabs', 'figure', 'gauge-list', ...inline];
const names = ['canvas', 'reader', 'editor-canvas', 'react', 'mobile', 'pdrender', 'pdrender-wasm'];

function audit(text) {
  const [header, rule, ...rows] = text.split('\n').filter((s) => s.startsWith('|'))
    .map((s) => s.split('|').slice(1, -1).map((v) => v.trim()));
  assert.deepEqual(header, ['Block', ...names], 'only independently scored renderers');
  assert.equal(rule.length, header.length);
  assert.deepEqual(rows.map(([type]) => type), pack.types, 'every public block once');
  assert.equal(rows.length, 46);
  const cells = new Map();
  for (const [type, ...marks] of rows) {
    assert.equal(marks.length, names.length);
    cells.set(type, marks);
    assert.ok(marks.slice(0, 2).every((m) => ['🟩 ✓', '🟥 ×'].includes(m)), 'both renders measured');
    for (const renderer of names.slice(2)) {
      const report = pack.reports.find((r) => r.renderer === renderer);
      const row = report.rows.find((r) => r.type === type);
      const server = row.via === 'host-paint' || (renderer === 'editor-canvas' && inline.includes(type));
      const expected = server ? '⬜ H' : row.status === 'unchecked' ? '⬜ ?'
        : row.status === 'pass' ? '🟩 ✓' : '🟥 ×';
      assert.equal(marks[names.indexOf(renderer)], expected, `${renderer}/${type} must be ${expected}`);
    }
  }
  assert.deepEqual(rows.filter((row) => row.includes('⬜ H')).map(([type]) => type).sort(), [...host].sort());
  for (const type of ['action', 'heading', 'eyebrow']) {
    assert.deepEqual(cells.get(type).slice(0, 2), ['🟩 ✓', '🟩 ✓'], `${type} drew its words and markup`);
  }
  const totals = [];
  const groups = /** @type {const} */ ([['Agility', 0, 2], ['Upstream CI', 2, 7], ['Total', 0, 7]]);
  for (const [label, from, to] of groups) {
    const marks = rows.flatMap(([, ...rest]) => rest.slice(from, to));
    const count = (symbol) => marks.filter((s) => s.startsWith(symbol)).length;
    totals.push(`**${label}** — ${count('🟩')} verified · ${count('🟥')} failed · ${count('⬜')} unverified`);
  }
  assert.deepEqual(text.split('\n').filter((s) => s.startsWith('**')), totals);
}

test('M5 links the heatmap to an executable proof', () => {
  const { milestones } = JSON.parse(readFileSync(new URL('../docs/roadmap.json', import.meta.url), 'utf8'));
  const text = 'The heatmap has no host-paint pass and no by-construction row';
  const row = milestones.find((m) => m.id === 'M5').criteria.find((c) => c.text === text);
  assert.deepEqual(row, { text, met: true, proof: 'judge/m5-heatmap.test.mjs' });
});

test('the published matrix counts verified, failed and unverified cells separately', () => {
  audit(output);
  console.log(output);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, output);
});

test('plant a green host-painted cell or add the self-scoring renderer to the table', () => {
  assert.throws(() => audit(output.replace('| ⬜ H |', '| 🟩 ✓ |')), /editor-canvas\/api-endpoint/);
  const inflated = output.replace(/^\| .*$/gm, (line) => line + (line.startsWith('| Block') ? ' elixir |' : ' 🟩 ✓ |'));
  assert.throws(() => audit(inflated), /independently scored/);
});

test('a cancelled paint that consumes server HTML is unverified even without via', () => {
  assert.deepEqual(pack.painted, inline);
  const canvas = pack.reports.find(r => r.renderer === 'editor-canvas');
  for (const type of inline) {
    const row = canvas.rows.find(r => r.type === type);
    assert.deepEqual([row.status, row.via], ['pass', undefined]);
    const line = output.split('\n').find(s => s.startsWith(`| ${type} |`));
    assert.ok(line.includes('⬜ H'));
    assert.throws(() => audit(output.replace(line, line.replace('⬜ H', '🟩 ✓'))), /must be ⬜ H/);
  }
});

// A deliberately impossible reference must fail for every block, even where the original already failed.
// Check both fresh paths in the published table as well as the actual comparator with one fault at a time.
const wrong = pack.goldens.map(g => ({ ...g, expectedHtml: `<m5-wrong>${g.type}</m5-wrong>` }));

function independent(results) {
  assert.deepEqual(results.map(r => r.renderer), ['canvas', 'reader']);
  for (const { renderer, rows } of results) {
    assert.deepEqual(rows.map(r => r.type), pack.types);
    for (const { type, status } of rows) assert.equal(status, 'fail', `${renderer}/${type} accepted its own reference`);
  }
}

test('each of the 92 comparisons rejects a foreign reference', () => {
  independent(renderChecks(wrong));
  const table = heatmap({ ...pack, goldens: wrong });
  for (const type of pack.types) assert.ok(table.includes(`| ${type} | 🟥 × | 🟥 × |`), type);
});

const others = pack.types.filter(type => type !== 'cards');
for (const target of ['cards', others[randomInt(others.length)]]) {
  test(`plant a self-comparison for ${target} alone`, () => {
    const mutant = renderChecks(wrong, (type, actual, expected) =>
      isDeepStrictEqual(type === target ? expected : actual, expected));
    assert.throws(() => independent(mutant), new RegExp(`canvas/${target} accepted its own reference`));
  });
}

test('the judge reads both the actual block and the independent reference', () => {
  for (const which of ['input', 'expectedHtml']) {
    const altered = structuredClone(pack);
    const action = altered.goldens.find((g) => g.type === 'action');
    if (which === 'input') action.input.href = 'https://example.test/changed';
    else action.expectedHtml = '<a href="https://example.com/docs">Wrong words</a>';
    assert.match(heatmap(altered), /^\| action \| 🟥 × \| 🟥 × \|/m, which);
  }
});

test('fail, missing and unchecked cannot silently become passes', () => {
  const altered = structuredClone(pack);
  for (const [i, status] of ['fail', 'missing', 'unchecked'].entries()) {
    altered.reports.find((r) => r.renderer === names[i + 3]).rows.find((r) => r.type === 'action').status = status;
  }
  const row = heatmap(altered).split('\n').find((s) => s.startsWith('| action |'));
  assert.equal(row, '| action | 🟩 ✓ | 🟩 ✓ | 🟩 ✓ | 🟥 × | 🟥 × | ⬜ ? | 🟩 ✓ |');
});

test('absent, stale, duplicated or disguised evidence fails closed', () => {
  assert.throws(() => heatmap({ ...pack, reports: [] }), /renderer inventory/);
  assert.throws(() => heatmap({ ...pack, types: [] }), /empty/);
  assert.throws(() => heatmap({ ...pack, goldens: [] }), /golden inventory/);
  const changed = structuredClone(pack);
  const ref = changed.reports.find((r) => r.renderer === 'elixir');
  ref.reference = false;
  assert.throws(() => heatmap(changed), /reference mismatch/);
  ref.reference = true;
  ref.pack_stamp = 'stale';
  assert.throws(() => heatmap(changed), /stale pack/);
  const duplicate = structuredClone(pack);
  const { rows } = duplicate.reports.find((r) => r.renderer === 'editor-canvas');
  rows[1] = rows[0];
  assert.throws(() => heatmap(duplicate), /block inventory/);
});
