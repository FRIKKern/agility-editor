// Writing on while the very first save of a page is on its way: how many letters are lost, and what does the page say?
import { appendFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { startPages } from '../test-support/two-pages-server.mjs';
import { chrome, visit } from '../test-support/two-pages-tab.mjs';

const { TREE = 'branch', LAB_OUT = 'lab-out.jsonl' } = process.env;
const state = TREE === 'main' ? 'draft' : 'published';
const START = 'Harbour words.', TYPED = ' Rain fell.\nThe boats came in.\nWe lit a fire.\nThen we ate.';
const WANT = START + TYPED.replace(/\n/g, ' ');
const tell = (/** @type {object} */ row) =>
  appendFileSync(LAB_OUT, `${JSON.stringify({ tree: TREE, state, ...row })}\n`);

/** Letters of `want` that `got` lacks, and letters it has too many, spaces left out. @param {string} want
 * @param {string} got */
function compare(want, got) {
  const a = want.replace(/\s/g, ''), b = got.replace(/\s/g, '');
  let row = new Array(b.length + 1).fill(0);
  for (const x of a) {
    const next = [0];
    for (let j = 0; j < b.length; j++) next.push(x === b[j] ? row[j] + 1 : Math.max(row[j + 1], next[j]));
    row = next;
  }
  return { lost: a.length - row[b.length], extra: b.length - row[b.length] };
}
const wordsOf = (/** @type {any} */ page) => page.section.blocks
  .flatMap((/** @type {any} */ block) => block.type === 'paragraph' ? [block.text] : []).join(' ');

test(`writing during the first save, ${TREE}`, async (t) => {
  const port = await chrome(t);
  for (const surface of ['paper', 'sdk', 'own+handle', 'own']) for (const delay of [300, 1500]) {
    for (const gap of [25, 50, 100]) {
      await t.test(`${surface}, ${delay} ms, a key each ${gap} ms`, { timeout: 90000 }, async (t) => {
        const server = await startPages({ surface, state }), tab = await visit(port, server, surface);
        t.after(async () => { await tab.close(); await server.close(); });
        await tab.load('one');
        server.control.delay = delay;
        await tab.open();
        const pace = await tab.type(TYPED, gap);
        await tab.press('Escape');
        await tab.settle();
        const shown = await tab.paragraphs(), stored = wordsOf(await server.stored('one'));
        tell({ part: 'typing', surface, delay, gap, pace, page: compare(WANT, shown), stored: compare(WANT, stored),
          shown, status: await tab.status(), warns: await tab.warns(), saves: server.saves.length,
          openBox: await tab.openBox() });
      });
    }
  }
});

const refused = () => Response.json({ error: { code: 'validation_failed',
  details: { sections: ['/sections/0/blocks/1/text: Must be at most 10 characters'] } } }, { status: 422 });
const cut = () => new Response('<h1>Error</h1>', { status: 500 });
const never = () => new Promise(() => {});
/** @type {[string, (save: { dry: boolean }, store: () => any) => any, boolean?][]} the last: only with a rehearsal */
const FATES = [
  ['the rehearsal fails (500)', ({ dry }, store) => dry ? cut() : store(), true],
  ['the rehearsal is refused (403)', ({ dry }, store) => dry ? Response.json({}, { status: 403 }) : store(), true],
  ['the rehearsal never answers', ({ dry }, store) => dry ? never() : store(), true],
  ['the save fails (500)', ({ dry }, store) => dry ? store() : cut()],
  ['the save is refused (422)', ({ dry }, store) => dry ? store() : refused()],
  ['the save never answers', ({ dry }, store) => dry ? store() : never()],
  ['the save is stored, the answer is 500', async ({ dry }, store) => dry ? store() : (await store(), cut())],
];
test(`the first save goes wrong while writing, ${TREE}`, async (t) => {
  const port = await chrome(t);
  for (const surface of ['paper', 'sdk', 'own+handle', 'own']) for (const [what, fate, rehearsed] of FATES) {
    if (rehearsed && (state === 'draft' || surface === 'own')) continue;
    await t.test(`${surface}: ${what}`, { timeout: 60000 }, async (t) => {
      const server = await startPages({ surface, state }), tab = await visit(port, server, surface);
      t.after(async () => { await tab.close(); await server.close(); });
      await tab.load('one');
      Object.assign(server.control, { delay: 300, fate });
      await tab.open();
      await tab.type(TYPED, 50);
      await tab.press('Escape');
      await sleep(3000);
      const shown = await tab.paragraphs();
      tell({ part: 'wrong', surface, what, page: compare(WANT, shown), shown, status: await tab.status(),
        warns: await tab.warns(), openBox: await tab.openBox(), saves: server.saves.length });
    });
  }
});
