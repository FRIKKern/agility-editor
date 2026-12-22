// The long article, written as a person writes: change your mind, go back, split, move, delete, undo, and paste a third.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { lap, METER } from './meter.mjs';
import { LAST, LEAD, OPENING, SECTIONS, TITLE } from './text2.mjs';

const GAP = 6;
/** + Block, a name, and into its words: Enter opens it and Ctrl+A takes the sample words. */
async function block(me, name, words) {
  await me.click('+ Block');
  await me.click(name);
  await me.wait(500);
  if (name !== 'Quote') { await me.key('Enter'); await me.key('Control+a'); }
  await me.type(words, GAP);
}
async function part(me, { heading, words, list, quote }) {
  await block(me, 'Heading', heading);
  await me.key('Enter');
  await me.at('Enter after a heading');
  await me.key('Escape');
  await block(me, 'Paragraph', words[0]);
  for (const more of words.slice(1)) { await me.key('Enter'); await me.type(more, GAP); }
  await me.key('Escape');
  if (quote) { await block(me, 'Quote', quote); await me.key('Escape'); }
  if (list) {
    await me.click('+ Block');
    await me.click('Add List');
    await me.wait(500);
    for (const [i, item] of list.entries()) {
      await me.click(`Item ${i + 1}`, { role: 'input' });
      await me.key('Control+a');
      await me.type(item, GAP);
    }
    await me.click('Apply');
    await me.wait(400);
  }
  await me.cost(heading);
  await lap(me, heading);
}
async function pasted(me, source) {
  await block(me, 'Paragraph', 'x');
  await me.key('Control+a');
  await me.paste(source);
  await me.see(`pasted ${source}`);
  await me.key('Escape');
  await me.wait(500);
  await me.see(`left ${source}`);
  await me.cost(source);
  await lap(me, source);
}

export const write = async (me, { url, out, site }) => {
  await me.tab.send('Page.addScriptToEvaluateOnNewDocument', { source: METER });
  await me.open('/');
  await me.wait(1500);
  await me.click('Welcome', { any: true, times: 2, dx: -60 });
  await me.key('Control+a');
  await me.type(TITLE, GAP);
  await me.key('Enter');
  await me.key('Control+a');
  await me.type(LEAD, GAP);
  for (const words of OPENING) { await me.key('Enter'); await me.type(words, GAP); }
  await me.key('Escape');
  await me.see('opening written');
  await me.cost('title and opening');
  await lap(me, 'title and opening');
  for (const one of SECTIONS) await part(me, one);
  await me.see('three parts written', { full: true });
  await pasted(me, 'wordlong');
  await pasted(me, 'weblong');
  await pasted(me, 'mail');
  for (const one of LAST) await part(me, one);
  await me.see('all written', { full: true });
  await keep(url, out, `written-${site}`);

  // Second thoughts.
  await me.clickText('Two brothers', { times: 2 });
  await me.wait(300);
  await me.key('Home');
  await me.at('double-click on a word');
  await me.clickText('Two brothers');
  await me.key('Enter');
  await me.wait(400);
  await me.see('split before Two brothers');
  await me.key('Escape');
  await me.key('Alt+ArrowUp', 2);
  await me.see('moved up twice');
  await me.key('Control+z');
  await me.key('Control+z');
  await me.see('two undone');
  await me.clickText('The worst find');
  await me.key('Delete');
  await me.wait(400);
  await me.see('paragraph deleted');
  await me.key('Control+z');
  await me.wait(400);
  await me.see('deletion undone');
  await me.click('A study in simple shapes.', { any: true });
  await me.key('Delete');
  await me.click('Return to the top', { any: true, dx: -90 });
  await me.key('Delete');
  await me.wait(400);
  await me.see('sample picture and button gone');
  await me.cost('second thoughts');
  await lap(me, 'second thoughts');
  await me.see('the whole article', { full: true });
  await me.history('at the end');
  await keep(url, out, `article-${site}`);
  await me.open('/live');
  await me.see('live', { full: true });
};

/** Keeps the stored page, so the next day can start from it. */
export async function keep(url, out, name) {
  await writeFile(join(out, `${name}.json`), await (await fetch(new URL('/api/draft', url))).text());
}
