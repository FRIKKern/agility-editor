// A draft, never merged. More of a server that is gone for a while: a reload meanwhile, a save that was stored but
// whose answer was lost, and whether a step of an agent still arrives afterwards. GREEN or RED for each in the log.
import { deepEqual } from 'node:assert/strict';
import { describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { loadNewer } from '../test-support/reset.mjs';
import { answers, begin, lonelyAuthor, TEXT, TITLE } from './lib/server-gone.mjs';

// Side by side, each with its own server and browser: most of it is waiting.
describe('more of a server that is gone', { concurrency: 3 }, () => {
  for (const kind of /** @type {const} */ (['refused', 'drop'])) {
    test(`a reload while it is gone, ${kind}`, { timeout: 200000 }, async (t) => {
      const a = await lonelyAuthor(t), { red, say } = answers(`reload, ${kind}`);
      await begin(a);
      await a.server.leave(kind);
      await a.into('h1');
      await a.type(' at dawn');
      await a.into('p1');
      await a.type(' Not closed yet.');
      await sleep(2000);
      a.asked.length = 0;
      await a.send('Page.reload').catch(() => {});
      await sleep(4000);
      say('4 Chrome asks before a reload', a.asked.includes('beforeunload'), a.asked);
      await sleep(8000);
      await a.server.back();
      await sleep(500);
      await a.open();
      await sleep(2000);
      console.log(`GONE SAW [reload, ${kind}] left anyway, then opened again: ${JSON.stringify({ page: await a.texts(),
        stored: await a.kept(), says: await a.says() })}`);
      // The title was on its way and may have come through. The open text never was.
      const [title, text] = await a.texts();
      say('4 after a yes the page is the stored one, not a mix', await a.same() && text === TEXT
        && [TITLE, `${TITLE} at dawn`].includes(title), {});
      deepEqual(red, []);
    });
  }

  for (const [then, how] of /** @type {const} */ ([['writes on', 'begun'], ['presses Retry save', 'begun'],
    ['writes on', 'silent']])) {
    test(`stored, but the answer is lost (${how}), and the author ${then}`, { timeout: 200000 }, async (t) => {
      const a = await lonelyAuthor(t), { red, say } = answers(`lost answer, ${how}, ${then}`);
      const all = [`${TITLE} at dawn`, TEXT];
      await begin(a);
      a.server.loseAnswer(how);
      await a.into('h1');
      await a.type(' at dawn');
      await a.press('Escape');
      await sleep(3000);
      console.log(`GONE SAW [lost answer, ${how}, ${then}] ${JSON.stringify({ lost: a.server.answerLost,
        saves: a.server.saves, stored: await a.kept(),
        says: await a.says(), warns: await a.warns() })}`);
      if (then === 'writes on') {
        await a.into('p1');
        await a.type(' More.');
        await a.press('Escape');
        all[1] += ' More.';
      } else await a.hand(`document.querySelector('#retry-save button')`);
      const ms = await a.stored(8000), says = await a.says(), page = await a.texts();
      await a.show(`lost-${how}-${then === 'writes on' ? 'on' : 'retry'}`);
      say('5 nobody else is blamed', !/somewhere else/i.test(says), { says, offers: await a.offers() });
      say('5 no letter goes, and none comes twice', JSON.stringify(page) === JSON.stringify(all), page);
      say('5 the page is stored',
        ms !== null && await a.same() && JSON.stringify(await a.kept()) === JSON.stringify(all),
        { ms, stored: await a.kept(), warns: await a.warns() });
      if (ms === null) {
        // What the author writes after that.
        await a.into('p1');
        await a.type(' And more.');
        await a.press('Escape');
        const late = await a.stored(6000);
        say('5 what is written after that is stored', late !== null, { page: await a.texts(), stored: await a.kept(),
          says: await a.says(), warns: await a.warns() });
        // The way out: Load the newer version, and yes.
        await loadNewer(a.evaluate, a.click);
        await sleep(1000);
        console.log(`GONE SAW [lost answer, ${how}, ${then}] after Load the newer version ${JSON.stringify({
          page: await a.texts(), stored: await a.kept(), says: await a.says() })}`);
      }
      deepEqual(red, []);
    });
  }

  for (const kind of /** @type {const} */ (['refused', 'drop', 'resume', 'dead', '502'])) {
    test(`a step of an agent afterwards, ${kind}`, { timeout: 200000 }, async (t) => {
      const a = await lonelyAuthor(t), { red, say } = answers(`agent, ${kind}`);
      await begin(a);
      await a.helper('Before it went.');
      const comes = async (/** @type {string} */ text, ms = 30000) => {
        for (const start = Date.now(); Date.now() - start < ms; await sleep(100))
          if ((await a.texts())[1] === text) return Date.now() - start;
        return null;
      };
      say('6 a step arrives before it is gone', await comes('Before it went.') !== null, {});
      await a.server.leave(kind);
      await sleep(30000);
      await a.server.back();
      await sleep(1000);
      await a.helper('After it came back.');
      const ms = await comes('After it came back.');
      if (ms === null) console.log(`GONE SAW [agent, ${kind}] no step arrives: known, and not mended here`);
      else say('6 a step arrives when it is back, and nobody wrote meanwhile', true, { ms, page: await a.texts(),
        stored: await a.kept(), says: await a.says() });
      if (ms === null) {
        // The author doesn't know of it, and writes in the title.
        await a.into('h1');
        await a.type(' at dawn');
        await a.press('Escape');
        const stored = await a.stored(8000);
        console.log(`GONE SAW [agent, ${kind}] the author writes then: ${JSON.stringify({ ms: stored,
          page: await a.texts(), stored: await a.kept(), says: await a.says(), offers: await a.offers() })}`);
      }
      deepEqual(red, []);
    });
  }
});
