// The next day: open the long article, time it, find a place in the middle, rewrite two paragraphs, move a part.
import { lap, METER } from './meter.mjs';
import { inject, OPENED, seed, words } from './seed.mjs';

const TYPED = 'We went back in April to see it for ourselves, and the water was already warm.';
export const timed = async (me, { url }) => {
  await inject(me, METER);
  await inject(me, OPENED);
  const rounds = async (what, place) => {
    for (const n of [1, 2, 3]) {
      await me.open('/');
      await me.wait(1500);
      await me.log(`OPENS ${what} (${n}): ${JSON.stringify(await me.evaluate('window.__opened'))}`);
    }
    for (const n of [1, 2]) {
      await me.clickText(place, { times: 2 });
      await me.wait(500);
      await lap(me, 'before typing');
      await me.type(TYPED, 55);
      await lap(me, `${what}: typed at a person's speed (${n})`);
      await me.key('Escape');
      await me.wait(1500);
      await lap(me, `${what}: saved (${n})`);
    }
  };
  await rounds('starting page', 'See how it fits');
  await seed(url, 'article');
  await rounds('long article', 'It sounds like a trick');
};

export const nextDay = async (me, { url }) => {
  await seed(url, 'article');
  await inject(me, METER);
  await me.open('/');
  await me.wait(1500);
  await me.see('opened the next day');
  await me.clickText('It sounds like a trick', { times: 2 });
  await me.cost('found the place in the middle');
  await me.key('Control+a');
  await me.type('It sounds like magic, but anyone can do the sums. The house uses a third of the power it used to, and '
    + 'still the pool is two degrees warmer than it was in 2015.', 10);
  await me.see('first paragraph rewritten');
  await me.key('Escape');
  await me.clickText('On the wall by the showers', { times: 2 });
  await me.key('Control+a');
  await me.type('A small dial by the showers shows how much heat comes from the harbour right now.', 10);
  await me.reload();
  await me.see('reloaded in the middle of a sentence');
  const kept = await words(url);
  await me.log(`KEPT after reload: first ${kept.includes('It sounds like magic')}, second ${
    kept.includes('A small dial by the showers')}`);
  // Move the part about the harbour above the part about what the builders found.
  await me.cost('rewriting');
  await me.click('Warm water from the harbour', { any: true, dx: -20 });
  await me.at('heading chosen');
  await me.clickText('A small dial by the showers');
  const from = await me.where('Warm water from the harbour', { any: true });
  await me.log(`the heading stands at ${JSON.stringify(from && [from.x, from.y].map(Math.round))}`);
  await me.clickText('Warm water from the harbour');
  const last = await me.where('A small dial by the showers', { any: true });
  if (last) await me.clickAt(last.left + 200, last.y, { mods: 8 });
  await me.see('heading to last paragraph with Shift');
  for (let i = 0; i < 3; i++) { await me.key('Alt+ArrowUp'); await me.see(`moved up ${i + 1}`); }
  await me.history('after moving');
  await me.key('Control+z', 3);
  await me.see('moves undone', { full: true });
  await me.cost('moving a part');
  await lap(me, 'the whole visit');
};
