// A draft, never merged. The server is gone for 30 seconds while an author goes on writing in the title and the
// paragraph, and then it is back on the same address with the same page. What does the page say, are all letters
// there, and are they stored? Each answer says GREEN or RED for itself in the log.
import { deepEqual } from 'node:assert/strict';
import { describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { answers, begin, lonelyAuthor, TEXT, TITLE } from './lib/server-gone.mjs';

const MORE = ' at dawn', LONG = ' The sea is calm and the gulls are still asleep.';
const NOT_SAVED = /not saved|isn’t saved|wasn’t saved|couldn’t reach|unsaved|offline/i;

// Side by side, each with its own server and browser: most of it is waiting.
describe('the server is gone while the author writes', { concurrency: 3 }, () => {
  for (const [kind, then] of /** @type {const} */ ([['refused', 'waits'], ['refused', 'writes on'], ['drop', 'waits'],
    ['resume', 'waits'], ['dead', 'waits'], ['502', 'waits']])) {
    test(`${kind}, and then the author ${then}`, { timeout: 240000 }, async (t) => {
      const a = await lonelyAuthor(t), name = `${kind}, ${then}`, { red, say } = answers(name);
      await begin(a);
      const gone = Date.now();
      await a.server.leave(kind);
      await a.into('h1');
      await a.type(MORE);
      const left = Date.now();
      await a.into('p1');
      // Steadily, for the rest of the half minute. After each letter the box holds all of them.
      const wrong = [], gap = (27000 - (Date.now() - gone)) / LONG.length;
      let shot = false;
      for (let i = 0; i < LONG.length; i++) {
        await a.type(LONG[i], gap - 15);
        const want = [TITLE + MORE, TEXT + LONG.slice(0, i + 1)], now = await a.texts();
        if (JSON.stringify(want.map((w) => w.trim())) !== JSON.stringify(now)) wrong.push({ i, now });
        if (!shot && NOT_SAVED.test(await a.says())) { shot = true; await a.show(`gone-${kind}`.toLowerCase()); }
      }
      if (!shot) await a.show(`gone-${kind}`);
      await a.press('Escape');
      await sleep(Math.max(0, gone + 30000 - Date.now()));
      const told = (await a.diary()).filter(([at]) => at >= gone).map(([at, words]) => [at - left, words]);
      const first = told.find(([, words]) => NOT_SAVED.test(words));
      const hangs = !['refused', '502'].includes(kind);
      // A save that hangs is given up after half a minute: that is looked at below.
      if (!hangs) say('1 the page says that it isn’t saved', !!first, { msAfterLeavingTheTitle: first?.[0], told });
      const all = [TITLE + MORE, TEXT + LONG], page = await a.texts();
      say('2 every letter stays, and the author writes on',
        !wrong.length && JSON.stringify(page) === JSON.stringify(all),
        { wrong: wrong.slice(0, 3), page });
      say('4 leaving warns while it is gone', await a.warns(), {});

      await a.server.back();
      let alone = await a.stored(20000);
      // Saving by itself after an error isn't built.
      console.log(`GONE SAW [${name}] by itself ${JSON.stringify({ ms: alone, says: await a.says(),
        offers: await a.offers() })}`);
      if (hangs && alone === null) {
        const late = (await a.diary()).find(([at, words]) => at >= gone && NOT_SAVED.test(words));
        say('1 a hanging save is given up, and the page says so', !!late, { msAfterLeavingTheTitle: late?.[0] - left,
          says: late?.[1] });
        await a.show(`given-up-${kind}`);
      }
      if (alone === null && then === 'writes on') {
        await a.into('p1');
        await a.type(' Now it is back.');
        await a.press('Escape');
        all[1] += ' Now it is back.';
        alone = await a.stored(20000);
        say('3 stored with the next edit', alone !== null, { ms: alone, says: await a.says() });
      } else if (alone === null) {
        const retry = `document.querySelector('#retry-save button')`;
        const can = await a.evaluate(`!!${retry}?.checkVisibility()`);
        if (can) { await a.hand(retry); alone = await a.stored(20000); }
        say('3 stored with Retry save', alone !== null, { there: can, ms: alone, says: await a.says() });
        if (!can) {
          await a.into('p1');
          await a.type(' Is it back?');
          await a.press('Escape');
          all[1] += ' Is it back?';
          alone = await a.stored(20000);
          say('3 stored with the next edit', alone !== null,
            { ms: alone, says: await a.says(), saves: a.server.saves });
          await a.show(`stuck-${kind}`);
        }
      }
      say('3 the page and the server have the same, all of it', await a.same()
        && JSON.stringify(await a.kept()) === JSON.stringify(all), { page: await a.texts(), stored: await a.kept() });
      deepEqual(red, []);
    });
  }
});
