// Two pages after each other in one tab: does anything of one ever reach the other? TREE names the code under test.
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { startPages, WORDS } from '../test-support/two-pages-server.mjs';
import { chrome, visit } from '../test-support/two-pages-tab.mjs';

const { TREE = 'branch', LAB_OUT = 'lab-out.jsonl' } = process.env;
const state = TREE === 'main' ? 'draft' : 'published';

test(`two pages in one tab, ${TREE}`, async (t) => {
  const port = await chrome(t);
  for (const surface of ['paper', 'sdk', 'sdk>', 'own+handle', 'own']) for (const numbers of ['same', 'different']) {
    await t.test(`${surface}, ${numbers} numbers`, { timeout: 120000 }, async (t) => {
      const server = await startPages({ surface: surface.replace('>', ''), state,
        numbers: /** @type {'same'} */ (numbers) });
      const tab = await visit(port, server, surface);
      t.after(async () => { await tab.close(); await server.close(); });
      /** @type {string[]} */ const found = [];
      /** @type {Record<string, any>} */ const seen = {};
      const other = { one: 'two', two: 'one' };
      /** @param {'one' | 'two'} id @param {string} step */
      const look = async (id, step) => {
        for (const [where, text] of Object.entries(await tab.everywhere())) {
          const hit = WORDS[other[id]].exec(text);
          if (!hit) continue;
          const near = text.slice(Math.max(0, hit.index - 25), hit.index + 25).replace(/\s+/g, ' ');
          found.push(`${step}: ${where} of ${id} has “${near}”`);
        }
        if (WORDS[other[id]].test(JSON.stringify(await server.stored(id)))) found.push(`${step}: stored in ${id}`);
      };
      const upAndDown = async (/** @type {'one' | 'two'} */ id, /** @type {string} */ step) => {
        const undo = await tab.all('Undo', () => look(id, `${step}, Undo`));
        const redo = await tab.all('Redo', () => look(id, `${step}, Redo`));
        await tab.settle();
        await look(id, `${step}, after Undo and Redo`);
        return `${undo}/${redo}`;
      };

      await tab.load('one');
      await tab.write(' lighthouse');
      await tab.settle();
      assert.match(JSON.stringify(await server.stored('one')), /lighthouse/, 'the first page is written in and saved');
      assert.match((await tab.everywhere()).page, WORDS.one, 'and the search finds words that are there');
      seen.field = await tab.halfField('Harbour half');

      await tab.go('two');
      seen.status = await tab.status();
      seen.warns = await tab.warns();
      await look('two', 'opening the second page');
      await tab.reload();
      await look('two', 'a reload there');
      seen.stepsOnTwo = await upAndDown('two', 'on the second page');
      await tab.write(' pears');
      await tab.settle();
      seen.stepsAfterWriting = await upAndDown('two', 'after writing in the second page');

      await tab.go('one');
      await look('one', 'back on the first page');
      assert.match(JSON.stringify(await server.stored('one')), /Harbour words\. lighthouse/, 'its words are there');
      await tab.reload();
      await look('one', 'a reload there');
      seen.stepsBack = await upAndDown('one', 'back on the first page');

      server.control.delay = 700;
      await tab.write(' beacon');
      // Paper waits 350 ms before it saves.
      if (surface === 'paper') await sleep(450);
      seen.onItsWay = server.control.inflight;
      if (surface !== 'own') await tab.go('two');
      server.control.delay = 0;
      if (surface !== 'own') {
        seen.pendingStatus = await tab.status();
        await tab.settle(2500);
        await look('two', 'after leaving with a save on its way');
        seen.pendingWarns = await tab.warns();
        seen.pendingStored = /beacon/.test(JSON.stringify(await server.stored('one')));
        seen.stepsPending = await upAndDown('two', 'after leaving with a save on its way');
      }
      // Whatever was sent to one page holds nothing of the other.
      for (const { id, body } of server.saves) {
        if (WORDS[other[/** @type {'one'} */ (id)]].test(body)) found.push(`sent to ${id}`);
      }
      seen.keys = (await tab.kept()).flat().map((/** @type {string[]} */ [key]) => key);
      const row = { part: 'pages', tree: TREE, state, surface, numbers, found: [...new Set(found)], seen };
      appendFileSync(LAB_OUT, `${JSON.stringify(row)}\n`);
      // On main at ab6524df this fails for `own, same numbers` only: Agility's own page finds its kept Undo steps by the
      // number alone, so they come back on another page with that number.
      assert.deepEqual(row.found, []);
    });
  }
});
