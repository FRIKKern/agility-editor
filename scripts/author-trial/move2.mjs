// Moving a whole part of an article: choose its heading and its paragraphs, and take them up above the part before.
import { seed } from './seed.mjs';

const chosen = async (me, what) => {
  const all = (await me.evaluate(me.controls)).split('\n').filter((l) => /^group ".*selected/.test(l));
  await me.log(`CHOSEN ${what}: ${all.length} blocks: ${all.map((l) => l.slice(6, 44)).join(' | ')}`);
};
const order = async (me, url, what) => {
  const { section } = await (await fetch(new URL('/api/draft', url))).json();
  await me.log(`ORDER ${what}: ${section.blocks.slice(8, 24).map((b) =>
    JSON.stringify(b.heading ?? b.text ?? b.items ?? b.quote ?? b.type).slice(1, 22)).join(' / ')}`);
};
export const movePart = async (me, { url }) => {
  await seed(url, 'article');
  await me.open('/');
  await me.wait(1500);
  await order(me, url, 'before');
  await me.clickText('Warm water from the harbour');
  await me.clickText('The old boiler', { mods: 8 });
  await chosen(me, 'heading, then Shift and the next');
  await me.clickText('It sounds like a trick', { mods: 8 });
  await me.clickText('On the wall by the showers', { mods: 8 });
  await chosen(me, 'heading, then Shift and each paragraph');
  await me.see('the part chosen');
  for (let i = 1; i <= 7; i++) {
    await me.key('Alt+ArrowUp');
    if (i === 1 || i === 3 || i === 7) { await order(me, url, `moved up ${i}`); await me.see(`moved up ${i}`); }
  }
  await chosen(me, 'after the moves');
  await me.see('the whole page after the moves', { full: true });
  await me.key('Control+z', 7);
  await me.wait(600);
  await order(me, url, 'undone');
  await me.open('/');
  await me.wait(1200);
  await me.clickText('Warm water from the harbour');
  await me.key('Shift+ArrowDown');
  await chosen(me, 'Shift and arrow down');
  await order(me, url, 'after Shift and arrow down');
  await me.see('Shift and arrow down');
  await me.cost('moving a part');
};
/** The place in the page after a reload. */
export const place = async (me, { url }) => {
  await seed(url, 'article');
  await me.open('/');
  await me.wait(1200);
  await me.clickText('It sounds like a trick');
  await me.wait(300);
  for (const n of [1, 2]) {
    const before = await me.evaluate('scrollY');
    await me.reload();
    await me.wait(1200);
    await me.log(`PLACE after reload ${n}: ${before} px before, ${await me.evaluate('scrollY')} px after`);
    await me.clickText('It sounds like a trick');
  }
};
