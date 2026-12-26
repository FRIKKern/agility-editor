// Two quick presses on a word: do both land on it? The first one chooses the block and opens the panel below, and the
// page may move in between.
import { textAt } from './look.mjs';
import { seed } from './seed.mjs';

const WORDS = ['The turning point', 'What saved the house', 'They also found a door'];
export const twice = async (me, { url }) => {
  await seed(url, 'article');
  for (const [i, low] of [[0, 90], [1, 90], [2, 90], [0, 400], [1, 400], [2, 400]]) {
    await me.open('/');
    await me.wait(1000);
    const high = await me.evaluate('innerHeight');
    for (let n = 0; n < 12; n++) {
      const at = await me.evaluate(textAt(WORDS[i]));
      const by = Math.round(at.top - (high - low));
      if (Math.abs(by) < 8) break;
      await me.wheel(by);
    }
    const before = await me.evaluate(textAt(WORDS[i]));
    await me.clickAt(before.left + 30, (before.top + before.bottom) / 2, { times: 2 });
    await me.wait(500);
    const now = await me.evaluate(textAt(WORDS[i])), y = await me.evaluate('scrollY');
    const focus = (await me.evaluate(me.controls)).split('\n').find((l) => l.includes('FOCUS')) ?? 'nothing';
    await me.log(`TWICE "${WORDS[i]}" ${low} px from the bottom: stood at ${Math.round(before.top)}, now at `
      + `${Math.round(now?.top ?? -1)}, scrolled ${y}, typing goes to ${focus.slice(0, 80)}`);
    if (i === 0) await me.see(`pressed twice ${low} px from the bottom`);
  }
};
