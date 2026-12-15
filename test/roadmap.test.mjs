// The roadmap: counts and states come from docs/roadmap.json, a met criterion needs a proof file, and the picture
// says the state in words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DOCS } from '../scripts/gen.mjs';
import { readRoadmap, roadmap } from '../scripts/roadmap.mjs';

function tree(milestones, files = []) {
  const dir = mkdtempSync(join(tmpdir(), 'agility-roadmap-'));
  mkdirSync(join(dir, 'docs'));
  writeFileSync(join(dir, 'docs/roadmap.json'), JSON.stringify({ milestones }));
  for (const f of files) writeFileSync(join(dir, f), 'proof');
  return dir;
}
const ms = [
  { id: 'M0', name: 'First', criteria: [
    { text: 'a', met: true, proof: 'a.txt' }, { text: 'b', met: true, proof: 'a.txt' }] },
  { id: 'M1', name: 'Second', criteria: [
    { text: 'c', met: true, proof: 'a.txt' }, { text: 'd', met: false, waits: 'X' }] },
  { id: 'M2', name: 'Third', criteria: [{ text: 'e', met: false }] },
];

test('both README palettes show the live counts for every milestone and the whole roadmap', () => {
  const root = join(import.meta.dirname, '..');
  const { milestones } = JSON.parse(readFileSync(join(root, 'docs/roadmap.json'), 'utf8'));
  const count = (criteria) => `${criteria.filter((c) => c.met).length} of ${criteria.length}`;
  const total = count(milestones.flatMap((m) => m.criteria));
  for (const [theme, paper, ink] of [['light', '#faf8f4', '#1c1917'], ['dark', '#141210', '#f3eee4']]) {
    const path = `docs/brand/roadmap-${theme}.svg`;
    const svg = readFileSync(join(root, path), 'utf8');
    assert.equal(svg, DOCS[path].make(root));
    assert.ok(svg.includes(`--paper:${paper};--ink:${ink}`));
    assert.doesNotMatch(svg, /prefers-color-scheme/);
    assert.ok(svg.includes(`>${total}</text>`), `${path}: ${total} criteria`);
    const cards = [...svg.matchAll(/<g data-milestone="(M\d+)">(.*?)<\/g>/gs)];
    assert.deepEqual(cards.map(([_, id, card]) => [id, card.match(/>(\d+ of \d+) met<\//)?.[1]]),
      milestones.map((m) => [m.id, count(m.criteria)]));
    if (milestones.some((m) => m.criteria.some((c) => !c.met))) {
      assert.equal(svg.match(/<g class="f\d+">/g)?.length, 17);
      assert.match(svg, /prefers-reduced-motion:reduce/);
    }
  }
});

test('states and counts are counted from the data', () => {
  const dir = tree(ms, ['a.txt']);
  try {
    const r = readRoadmap(dir);
    assert.deepEqual(r.problems, []);
    assert.deepEqual(r.milestones.map((m) => [m.state, m.met, m.total]),
      [['done', 2, 2], ['moving', 1, 2], ['not started', 0, 1]]);
    assert.equal(r.current, 1);
    const svg = roadmap(dir);
    assert.match(svg, /<desc id="d">1 of 3 milestones done\. M1, Second, is moving: 1 of 2 criteria met; waiting on X/);
    assert.match(svg, />waits on X</);
    assert.match(svg, /M2 not started/);
    assert.equal((svg.match(/class="pulse|class="r pulse/g) ?? []).length, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a met criterion without a proof file is a problem, and the picture is not drawn', () => {
  const dir = tree(ms);
  try {
    assert.match(readRoadmap(dir).problems.join('\n'), /M0: "a" is met without a proof file/);
    assert.throws(() => roadmap(dir), /met without a proof file/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('no milestones, a milestone out of order or without criteria, and a met that still waits are problems', () => {
  const dir = tree([{ id: 'M1', name: 'Late', criteria: [] }, { id: 'M1', name: 'W', criteria: [
    { text: 'w', met: true, proof: 'a.txt', waits: 'Y' }] }], ['a.txt']);
  const none = tree([]);
  try {
    const p = readRoadmap(dir).problems.join('\n');
    assert.match(p, /milestone 1 is M1, want M0/);
    assert.match(p, /M1 has no criteria/);
    assert.match(p, /"w" is met but still waits/);
    assert.match(readRoadmap(none).problems.join('\n'), /no milestones/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(none, { recursive: true, force: true });
  }
});

test('the dog stays inside the picture at the last milestone', () => {
  const done = { text: 'f', met: true, proof: 'a.txt' };
  const seven = [...Array(7)].map((_, i) => ({ id: `M${i}`, name: `Step ${i}`,
    criteria: i < 6 ? [done] : [done, done, done, { text: 'g', met: false }] }));
  const dir = tree(seven, ['a.txt']);
  try {
    const frames = [...roadmap(dir).matchAll(/class="f[ab]"><path class="i" d="([^"]+)"/g)];
    const xs = frames.flatMap((m) => [...m[1].matchAll(/M(\d+) /g)].map((x) => Number(x[1])));
    assert.ok(xs.length && Math.max(...xs) < 992, `the dog reaches x ${Math.max(...xs)}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('when every milestone is done there is no dog and no pulse', () => {
  const dir = tree([ms[0]], ['a.txt']);
  try {
    const svg = roadmap(dir);
    assert.match(svg, /1 of 1 milestones done\./);
    assert.doesNotMatch(svg, /pulse"|class="fa"/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
