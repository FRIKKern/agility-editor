// One case of "one text" from start to end: the page it starts from, what the author does, the verdict and its line.
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { judge, tidy } from './one-text-judge.mjs';

/** @typedef {{ case: string, place: string, passed: boolean, why: string[], counts?: boolean, lost?: number,
 *   moved?: number, extra?: number, keys?: number | null, px?: number, letters?: number, pace?: number,
 *   slowest?: { key: string, ms: number }, said?: string[] }} Row `said`: what a text was turned away with */
/** One result line for a case: printed, and kept in ONE_TEXT_OUT for scripts/one-text.mjs.
 * @param {import('node:test').TestContext} t @param {Row} row */
export function report(t, row) {
  const line = JSON.stringify(row), out = process.env.ONE_TEXT_OUT;
  t.diagnostic(`ONE-TEXT ${line}`);
  if (!out) return;
  mkdirSync(out, { recursive: true });
  appendFileSync(join(out, 'lines.jsonl'), `${line}\n`);
}

/** @typedef {import('./one-text-tab.mjs').Page} Page */
/** @typedef {import('./one-text-judge.mjs').Unit} Unit */
/** @typedef {import('./one-text-judge.mjs').Seen} Seen */
/** One case: the page it starts from, what the author does, and every paragraph that should then be on the page.
 * `hand` is the right result as blocks, when it is not paragraphs alone. `after` finds what only this case asks for.
 * @typedef {{ name: string, place: string, counts?: boolean, blocks: any[], values?: object, want: Unit[],
 *   hand?: any[], phone?: Record<string, number[]>, handPhone?: Record<string, number[]>,
 *   rule?: Parameters<typeof judge>[2],
 *   act: (page: Page, say: (what: unknown) => void) => Promise<Partial<Row> & { said?: string[], want?: Unit[] }>,
 *   after?: (got: Awaited<ReturnType<Page['found']>>, page: Page) => string[] | Promise<string[]> }} Case */

/** Runs one case and reports it, also when it never gets to its end. Red unless the case passed.
 * @param {import('node:test').TestContext} t @param {Page} page @param {Case} each */
export const runCase = (t, page, each) => t.test(`${each.name}, ${each.place}`, { timeout: 100000 }, async (s) => {
  const { name, place, counts, blocks, values, phone, rule } = each, log = /** @type {unknown[]} */ ([]);
  /** @type {Row} */ let row = { case: name, place, passed: false, why: [] };
  try {
    await page.fresh(blocks, values, phone);
    page.counts.total = 0;
    page.slowest.ms = 0;
    const { why = [], said = [], want = each.want, ...more } = await each.act(page, (what) => log.push(what));
    const got = { ...await page.found(), said }, keys = page.counts.total;
    const texts = (/** @type {Seen[]} */ list) => list.map((one) => tidy(one.text));
    log.push({ want: want.map((unit) => unit.text ?? unit.runs), page: texts(got.page), again: texts(got.again),
      saved: got.saved.map((one) => one.runs) });
    const end = judge(want, got, rule), all = [...why, ...end.why, ...await each.after?.(got, page) ?? []];
    row = { ...row, ...end, ...more, keys, slowest: { ...page.slowest }, passed: !all.length, why: [...new Set(all)],
      ...(end.refused && { said }) };
  } catch (error) { row.why = [`stopped: ${String(error?.message ?? error).split('\n')[0]}`]; }
  if (counts === false) row.counts = false;
  report(s, row);
  if (row.passed) return;
  for (const part of log) s.diagnostic(JSON.stringify(part).slice(0, 4000));
  if (counts !== false) assert.fail(`${name}, ${place}: ${row.why.join(', ')}`);
});
