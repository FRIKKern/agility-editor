// The roadmap's <desc> names every milestone's state from docs/roadmap.json, for any mix of met criteria.
// A range like "M4 to M6" only covers milestones that are all not started.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readRoadmap, roadmap } from '../scripts/roadmap.mjs';

const root = join(import.meta.dirname, '..');
const real = JSON.parse(readFileSync(join(root, 'docs/roadmap.json'), 'utf8')).milestones;
const desc = (svg) => svg.match(/<desc id="d">(.*?)<\/desc>/s)?.[1] ?? assert.fail('no <desc>');

/** The real milestones with `met[id]` criteria met in each named one, drawn in a scratch tree. */
function draw(met) {
  const milestones = real.map((m) => ({
    ...m,
    criteria: m.criteria.map((c, k) => {
      const on = m.id in met ? k < met[m.id] : c.met;
      return on ? { text: c.text, met: true, proof: 'p.txt' } : { text: c.text, met: false };
    }),
  }));
  const dir = mkdtempSync(join(tmpdir(), 'agility-roadmap-desc-'));
  try {
    mkdirSync(join(dir, 'docs'));
    writeFileSync(join(dir, 'docs/roadmap.json'), JSON.stringify({ milestones }));
    writeFileSync(join(dir, 'p.txt'), 'proof');
    const r = readRoadmap(dir);
    assert.deepEqual(r.problems, []);
    return { r, text: desc(roadmap(dir)) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Each milestone's state, read back from the words. */
function said(text, ids) {
  const not = text.match(/([^.]*) not started\./)?.[1] ?? '';
  const named = new Set();
  for (const [, a, b] of not.matchAll(/M(\d+)(?: to M(\d+))?/g))
    for (let i = Number(a); i <= Number(b ?? a); i++) named.add(`M${i}`);
  return ids.map((id) => [id, named.has(id) ? 'not started'
    : new RegExp(`\\b${id}, [^,]+, is moving:`).test(text) ? 'moving' : 'done']);
}

test('on the real roadmap the <desc> in all three pictures matches each milestone\'s state', () => {
  const r = readRoadmap(root);
  assert.deepEqual(r.problems, []);
  const ids = r.milestones.map((m) => m.id);
  const done = r.milestones.filter((m) => m.state === 'done').length;
  for (const theme of ['auto', 'light', 'dark']) {
    const file = theme === 'auto' ? 'docs/brand/roadmap.svg' : `docs/brand/roadmap-${theme}.svg`;
    const text = desc(readFileSync(join(root, file), 'utf8'));
    assert.equal(text, desc(roadmap(root, /** @type {any} */ (theme))), file);
    assert.ok(text.startsWith(`${done} of ${r.milestones.length} milestones done.`), file);
    assert.deepEqual(said(text, ids), r.milestones.map((m) => [m.id, m.state]), file);
    for (const m of r.milestones) assert.ok(text.includes(` ${m.id} ${m.met}/${m.total} `), `${file}: ${m.id}`);
  }
});

test('M3 at 4 of 5, M5 at 1 of 4 and M6 at 2 of 4: M5 and M6 are moving, only M4 is not started', () => {
  const { r, text } = draw({ M3: 4, M4: 0, M5: 1, M6: 2 });
  assert.equal(r.current, 3);
  assert.doesNotMatch(text, /M4 to M6 not started/);
  assert.match(text, /M5, Universal, is moving: 1 of 4 criteria met\./);
  assert.match(text, /M6, Many hands, is moving: 2 of 4 criteria met\./);
  assert.match(text, /\. M4 not started\./);
  assert.match(text, / M4 0\/4 · M5 1\/4 · M6 2\/4 · /);
  assert.deepEqual(said(text, r.milestones.map((m) => m.id)), r.milestones.map((m) => [m.id, m.state]));
});

test('a moving milestone between two not started ones splits the range', () => {
  const { r, text } = draw({ M3: 4, M4: 0, M5: 1, M6: 0 });
  assert.equal(r.current, 3);
  assert.doesNotMatch(text, /M4 to M6/);
  assert.match(text, /M5, Universal, is moving: 1 of 4 criteria met\. M4 and M6 not started\./);
  assert.deepEqual(said(text, r.milestones.map((m) => m.id)), r.milestones.map((m) => [m.id, m.state]));

  const gaps = draw({ M2: 0, M3: 0, M4: 1, M5: 0, M6: 0 });
  assert.equal(gaps.r.current, 2);
  assert.match(gaps.text, new RegExp('M2, Hands, is moving: 0 of 4 criteria met\\. '
    + 'M4, The site, is moving: 1 of 4 criteria met\\. M3 and M5 to M6 not started\\. The dog jumps at M2\\.'));
});

test('with M3 done, M4 at 0 of 4 is the current milestone, so it is moving and the dog jumps there', () => {
  const ids = (r) => r.milestones.map((m) => m.id);
  const rest = draw({ M3: 5, M4: 0, M5: 0, M6: 0 });
  assert.equal(rest.r.current, 4);
  assert.match(rest.text, new RegExp('M4, The site, is moving: 0 of 4 criteria met\\. '
    + 'M5 to M6 not started\\. The dog jumps at M4\\.'));
  assert.deepEqual(said(rest.text, ids(rest.r)), rest.r.milestones.map((m) => [m.id, m.state]));

  const one = draw({ M3: 5, M4: 0, M5: 1, M6: 0 });
  assert.equal(one.r.current, 4);
  assert.match(one.text, new RegExp('M4, The site, is moving: 0 of 4 criteria met\\. '
    + 'M5, Universal, is moving: 1 of 4 criteria met\\. M6 not started\\. The dog jumps at M4\\.'));
  assert.deepEqual(said(one.text, ids(one.r)), one.r.milestones.map((m) => [m.id, m.state]));
});

test('three separate runs are listed with commas', () => {
  const three = draw({ M1: 1, M2: 0, M3: 1, M4: 0, M5: 1, M6: 0 });
  assert.match(three.text, / M2, M4, and M6 not started\./);
  assert.deepEqual(said(three.text, three.r.milestones.map((m) => m.id)),
    three.r.milestones.map((m) => [m.id, m.state]));
});

test('with every criterion met the <desc> says all milestones are done, nothing moving, no dog', () => {
  const all = Object.fromEntries(real.map((m) => [m.id, m.criteria.length]));
  const { r, text } = draw(all);
  const n = real.length, total = real.reduce((s, m) => s + m.criteria.length, 0);
  assert.equal(r.current, -1);
  assert.ok(r.milestones.every((m) => m.state === 'done'));
  assert.ok(text.startsWith(`${n} of ${n} milestones done. M0 `), text);
  assert.doesNotMatch(text, /moving|not started|dog/);
  assert.ok(text.endsWith(` · ${total}/${total} criteria met.`), text);
});
