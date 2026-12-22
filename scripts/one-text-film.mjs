// The same short piece of writing done by keyboard and filmed, at 1440 and 390 pixels, whatever the version. Four steps
// after the empty paragraph is opened: paste three paragraphs; add " Later:" at the end of the paragraph above; join
// that one with the first pasted, a space between; save. For each step the script tries the same fixed list of ways,
// shortest first, on a page of its own, and films the first that works. A step no way can do ends the film there.
//   node scripts/one-text-film.mjs    writes task-<width>.webm and task.json to AGILITY_EVIDENCE_DIR (or evidence)
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { between } from '../test-support/one-text-blocks.mjs';
import { film, play } from '../test-support/one-text-film.mjs';
import { ABOVE, BELOW, compare, readCases, textOf } from '../test-support/one-text-judge.mjs';
import { text, under } from '../test-support/one-text-keys.mjs';
import { author, CTRL } from '../test-support/one-text-tab.mjs';

const out = join(resolve(process.env.AGILITY_EVIDENCE_DIR ?? 'evidence'), 'one-text');
const PASTED = readCases()[0], [first, ...others] = PASTED.units, LATER = ' Later:';
const times = (/** @type {string} */ key, /** @type {number} */ n) => Array(n).fill(key);
const range = (/** @type {number} */ n) => Array.from({ length: n }, (_, i) => i);

/** Each step: its name, the ways to do it, and the page's words after it. A way is a list of keys; "Ctrl+" goes before
 * a key pressed with it, and a text in quotes is typed. */
const STEPS = [
  { name: 'paste three paragraphs', ways: [['Ctrl+v']], want: [text(ABOVE), first, ...others, text(BELOW)] },
  { name: 'add a word to the paragraph above', ways: [
    ...range(9).map((n) => [...times('ArrowUp', n + 1), 'End']), ...range(4).map((n) => [...times('ArrowUp', n + 1),
      'Home', 'ArrowLeft']), ...range(5).map((n) => ['Escape', ...times('ArrowUp', n), 'Enter', 'End']),
  ].map((way) => [...way, `"${LATER}"`]), want: [text(ABOVE + LATER), first, ...others, text(BELOW)] },
  { name: 'join it with the next', ways: [['" "', 'Delete'], ['Delete', '" "'], ['ArrowRight', 'Backspace', '" "'],
    ['Escape', 'ArrowDown', 'Enter', 'Home', 'Backspace', '" "'],
    ['Escape', 'ArrowDown', 'Enter', 'Ctrl+a', 'Ctrl+x', 'Backspace', '" "', 'Ctrl+v'],
    // Where nothing joins two paragraphs, the words are typed again.
    ['Escape', 'ArrowDown', 'Enter', 'Ctrl+a', 'Delete', 'Backspace', `" ${textOf(first)}"`],
  ], want: [text(`${ABOVE}${LATER} ${textOf(first)}`), ...others, text(BELOW)] },
  { name: 'save', ways: [['Escape']], want: [text(`${ABOVE}${LATER} ${textOf(first)}`), ...others, text(BELOW)] },
];
/** Each letter typed is a press. @param {string[]} way */
const presses = (way) => way.reduce((all, key) => all + (key.startsWith('"') ? key.length - 2 : 1), 0);

/** @param {import('../test-support/one-text-tab.mjs').Page} page @param {string[]} way
 * @param {(key: string) => Promise<unknown>} [show] says the key about to be pressed, at an author's pace */
async function go(page, way, show = async () => {}) {
  for (const key of way) {
    if (key.startsWith('"')) {
      for (const c of key.slice(1, -1)) { await show(c); await page.press(c); }
      continue;
    }
    await show(key);
    if (key === 'Ctrl+v') await page.paste();
    else if (key.startsWith('Ctrl+')) await page.hit(key.slice(5), CTRL);
    else await page.hit(key);
    // The next key waits for a save, as an author who looks at the page does.
    await page.rest(250);
  }
  await page.rest(250);
}
const start = async (/** @type {import('../test-support/one-text-tab.mjs').Page} */ page) => {
  await page.fresh(between(''));
  await page.copy(PASTED);
  await page.open('');
};

for (const width of [1440, 390]) test(`the same task at ${width}`, { timeout: 420000 }, async (t) => {
  const page = await author(t, width), found = /** @type {string[][]} */ ([]);
  for (const { ways, want } of STEPS) {
    const shortest = [...ways].sort((a, b) => presses(a) - presses(b));
    /** @type {string[] | undefined} */ let works;
    for (const way of shortest) {
      await start(page);
      for (const before of found) await go(page, before);
      try { await go(page, way); } catch { continue; }
      const shown = await page.page();
      if (compare(under(...want), shown).split) { works = way; break; }
      t.diagnostic(`${way.join(' ')} gives ${JSON.stringify(shown.map((each) => each.text))}`);
    }
    if (!works) break;
    found.push(works);
  }
  await start(page);
  const reel = await film(page.port, await page.evaluate('location.href'));
  await sleep(800);
  for (const way of found) await go(page, way, async (key) => {
    await sleep(key.length === 1 ? 90 : 300);
    reel.say(key === ' ' ? 'Space' : key);
  });
  await sleep(1200);
  const frames = await reel.stop(), steps = STEPS.map(({ name }, i) => ({ name, way: found[i] ?? null,
    presses: found[i] ? presses(found[i]) : null }));
  const got = await page.found(false), end = compare(under(...STEPS[STEPS.length - 1].want), got.saved);
  const finished = found.length === STEPS.length && end.split && end.format;
  const row = { width, finished, presses: finished ? steps.reduce((all, each) => all + each.presses, 0) : null, steps };
  const tab = await openTab(page.port);
  t.after(() => tab.close());
  const film64 = await play(tab, frames, width);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `task-${width}.webm`), Buffer.from(film64, 'base64'));
  writeFileSync(join(out, `task-${width}.json`), `${JSON.stringify(row, null, 1)}\n`);
  t.diagnostic(`TASK ${JSON.stringify(row)}`);
  assert.ok(frames.length > 5, 'the page was filmed');
});
