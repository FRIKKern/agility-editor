// Only the keyboard: write, format, add a block, move it, check the page.
import { seed, words } from './seed.mjs';

const tabTo = async (me, name, back = false) => {
  for (let i = 0; i < 45; i++) {
    const now = (await me.evaluate(me.controls)).split('\n').find((l) => l.includes('FOCUS')) ?? '';
    if (now.includes(name)) { await me.log(`reached "${name}" after ${i} keys`); return true; }
    await me.key(back ? 'Shift+Tab' : 'Tab');
  }
  await me.log(`NOT REACHED with 45 keys: "${name}"`);
  return false;
};
export const keys = async (me, { url }) => {
  await seed(url, 'article');
  await me.open('/');
  await me.wait(1500);
  await tabTo(me, 'Heading: The old bath house');
  await me.key('ArrowDown', 2);
  await me.at('two arrows down');
  await me.see('third block chosen');
  await me.key('Enter');
  await me.key('End');
  await me.type(' It was a ');
  await me.key('Control+i');
  await me.type('very');
  await me.key('Control+i');
  await me.type(' small leak.');
  await me.key('Shift+ArrowLeft', 5);
  await me.key('Control+k');
  await me.wait(400);
  await me.see('link asked for');
  await me.type('https://harbour.example/leak');
  await me.key('Enter');
  await me.wait(300);
  await me.see('link made');
  await me.key('Escape');
  await me.wait(500);
  await me.log(`KEPT: ${(await words(url)).match(/It was a.{0,200}/)?.[0]}`);
  await me.at('after Escape');
  await me.cost('write and format');
  await tabTo(me, 'button "+ Block"', true);
  await me.key('Enter');
  await me.wait(500);
  await me.at('block menu open');
  await me.type('quote');
  await me.wait(300);
  await me.see('filtered to quote');
  await me.key('ArrowDown');
  await me.key('Enter');
  await me.wait(700);
  await me.at('quote added');
  await me.type('I came for the warm floor.');
  await me.key('Escape');
  await me.wait(400);
  await me.at('quote left');
  await me.see('quote written');
  await me.key('Alt+ArrowDown', 2);
  await me.see('quote moved');
  await me.cost('a quote, added and moved');
  await tabTo(me, 'button "Check page"', true);
  await me.key('Enter');
  await me.wait(25000);
  await me.at('checked');
  await me.see('page checked');
  await me.cost('check page');
};
