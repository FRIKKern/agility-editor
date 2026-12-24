// For a measurement, never merged. Made-up rounds: what its judge says when a fault wasn't there without the mend, when
// Apply's clicks are lost with it, and when a share is missing. And the reset before each round. No browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judge, SETS, WORD } from './measure-hold-still-read.mjs';

/** @typedef {{ lost?: boolean, moved?: number, usable?: boolean, wrong?: boolean }} Made */
/** One round as the page tells it. @param {any} set @param {number} n @param {Made} made */
function row(set, n, { lost = false, moved = 0, usable = true, wrong = false }) {
  const { what } = set, one = what === 'double' ? 'label' : what, apply = what === 'Apply';
  const mark = (/** @type {string} */ type, /** @type {number} */ by) =>
    ({ type, y: 100, on: type === 'click' && lost ? '' : one, name: '', what: 'div', tops: { [one]: 500 + by } });
  return { ...set, part: n % 5 + 1, round: Math.floor(n / 5) + 1, ...(!usable && { failed: 'made up' }),
    start: { y: 200, grown: set.form === 'grown' }, aimed: { seen: true },
    marks: [mark('pointerdown', 0), mark('pointerup', moved), mark('click', moved)],
    told: { was: 'Words', now: lost ? 'Words' : `Words${WORD}`, focused: !lost, others: wrong ? ['alt'] : [],
      inPage: false, applied: apply && lost ? 'Words' : 'Changed' } };
}
/** Every round of five shares. Without the mend 14 of 30 are lost or moved, with it none, but for what `made` says.
 * @param {(set: any, n: number) => Made | undefined} [made] */
const rounds = (made = () => undefined) => SETS.flatMap((set) => Array.from({ length: 30 }, (_, n) => {
  const fault = set.arm === 'without' && set.form === 'grown' && n < 14;
  return row(set, n, made(set, n) ?? (fault ? { lost: set.what !== 'Apply', moved: 15 } : {}));
}));
const verdict = (/** @type {any[]} */ rows) => judge(rows).at(-1);
const lineOf = (/** @type {any[]} */ rows, /** @type {string} */ name) =>
  judge(rows).find((line) => line.startsWith(`${name}:`)) ?? '';
const NAMES = { label: 'Label', href: 'Link URL', double: 'The double-click', Apply: 'Apply' };

test('28 of 60 without the mend and none with it: it works, for each kind', () => {
  assert.equal(verdict(rounds()), 'VERDICT: IT WORKS');
  for (const name of Object.values(NAMES)) assert.match(lineOf(rounds(), name), /: works\. .* 28 of 60 /);
});

for (const [what, name] of Object.entries(NAMES)) {
  test(`${name}: with 14 of 60 without the mend it is not shown, and never works; 15 are enough`, () => {
    const with60 = (/** @type {number} */ most) => rounds((set, n) =>
      set.what === what && set.form === 'grown' && set.arm === 'without'
        ? n < (set.pace === 'slow' ? 7 : most - 7) ? { lost: what !== 'Apply', moved: 15 } : {} : undefined);
    assert.doesNotMatch(verdict(with60(14)), /IT WORKS$/);
    assert.match(verdict(with60(14)), new RegExp(`^VERDICT: IT WORKS ONLY FOR: .*NOT SHOWN: ${name}$`));
    assert.match(lineOf(with60(14), name), /: not shown\. Without the mend 14 of 60 /);
    assert.equal(verdict(with60(15)), 'VERDICT: IT WORKS');
  });
  test(`${name}: 5 of 60 lost with the mend is too many, 4 are not`, () => {
    const with60 = (/** @type {number} */ most) => rounds((set, n) =>
      set.what === what && set.form === 'grown' && set.arm === 'with'
        ? { lost: n < (set.pace === 'slow' ? 2 : most - 2) } : undefined);
    assert.equal(verdict(with60(5)), `VERDICT: IT DOES NOT WORK: ${name}`);
    assert.equal(verdict(with60(4)), 'VERDICT: IT WORKS');
  });
}

test('all 60 clicks on Apply lost with the mend: it does not work', () => {
  assert.match(verdict(rounds(({ what, arm }) => what === 'Apply' && arm === 'with' ? { lost: true } : undefined)),
    /DOES NOT WORK/);
});

test('nothing shown without the mend: not measured', () => {
  assert.equal(verdict(rounds(() => ({}))), 'VERDICT: NOT MEASURED');
});

test('letters in the wrong place once, or Apply moved once, with the mend: it does not work', () => {
  const once = (/** @type {string} */ what, /** @type {Made} */ made) => rounds((set, n) =>
    set.what === what && set.form === 'grown' && set.arm === 'with' && !n ? made : undefined);
  assert.equal(verdict(once('href', { wrong: true })), 'VERDICT: IT DOES NOT WORK: Link URL');
  assert.equal(verdict(once('Apply', { moved: 2 })), 'VERDICT: IT DOES NOT WORK: Apply');
});

test('a share missing, given twice, or broken off: not measured, and the count is the real one', () => {
  const all = rounds(), four = all.filter(({ part }) => part !== 5);
  assert.equal(verdict(four), 'VERDICT: NOT MEASURED');
  assert.match(lineOf(four, 'Label'), /: not measured\. .* of 48 lost .* 0 of 48 lost/);
  assert.equal(judge(four).join('\n').includes('of 60'), false);
  assert.equal(verdict([...four, ...all.filter(({ part }) => part === 1)]), 'VERDICT: NOT MEASURED');
  assert.equal(verdict([...all, ...all.filter(({ part }) => part === 1)]), 'VERDICT: NOT MEASURED');
  assert.equal(verdict(all.slice(0, -1)), 'VERDICT: NOT MEASURED');
});

test('fewer than 24 usable rounds in one set, or a form that never grew losing 3: not measured', () => {
  const some = (/** @type {number} */ bad) => rounds((set, n) =>
    set.what === 'Apply' && set.arm === 'with' && set.pace === 'slow' && n < bad ? { usable: false } : undefined);
  assert.equal(verdict(some(6)), 'VERDICT: IT WORKS');
  assert.equal(verdict(some(7)), 'VERDICT: NOT MEASURED');
  assert.equal(verdict(rounds((set, n) => set.form === 'capped' && set.pace === 'slow' && n < 3 ? { lost: true }
    : undefined)), 'VERDICT: NOT MEASURED');
});

test('the reset: asked for, and refused when the server says no or still has what Apply saved', async () => {
  const { reset } = await import('./measure-hold-still-reset.mjs');
  /** @type {string[]} */ let asked = [];
  const server = (/** @type {{ status?: number, start?: boolean, label?: string }} */
    { status = 200, start = true, label = 'Return to the top' } = {}) =>
    async (/** @type {URL} */ to, /** @type {{ method?: string }} */ { method = 'GET' } = {}) => {
      asked.push(`${method} ${to.pathname}`);
      return { ok: method === 'GET' || status === 200, status,
        json: async () => ({ start, section: { blocks: [{ id: 'a1', label }] } }) };
    };
  await reset('http://127.0.0.1:1/', server());
  assert.deepEqual(asked, ['POST /api/reset', 'GET /api/draft']);
  await assert.rejects(reset('http://127.0.0.1:1/', server({ status: 409 })), /refused: 409/);
  await assert.rejects(reset('http://127.0.0.1:1/', server({ start: false })), /another page/);
  await assert.rejects(reset('http://127.0.0.1:1/', server({ label: 'Changed' })), /another page/);
});
