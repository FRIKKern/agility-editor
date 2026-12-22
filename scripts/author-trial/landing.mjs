// A landing page from start to end, then a change of mind, the phone, the email and publishing.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { hands } from './hands.mjs';

const COLUMNS = [['Rowing boats', 'Two seats, two oars and a basket for lunch.', 'web', 'Red roofs by the water'],
  ['Canoes', 'Light, quick and easy to carry over the bank.', 'web2', 'Four stalls in the sun'],
  ['Small sails', 'For those who have done it before, or want to learn.', 'small', 'A row of coloured tents']];
export const landing = async (me, { url, out, site }) => {
  const { eye, choose, wide, carry, add, words, picture } = hands(me);
  await me.open('/');
  await me.wait(800);
  // The heading, and the wide picture under it.
  await me.click('Welcome', { any: true, times: 2, dx: -60 });
  await words('A quiet day on the river');
  await me.key('Enter');
  await words('Rent a boat for an hour or a day. We open when the ice is gone.');
  await me.key('Escape');
  await choose('Image', 0);
  await picture(me.files.web, 'The river with four boat houses');
  await wide('Image', 0, 1400, 'pulling the picture as wide as it goes');
  await me.layout('picture wide');
  await me.see('heading and wide picture', { full: true });
  await me.cost('1 heading and wide picture');
  // Three columns: a picture, a heading and a text in each.
  await choose('Image', 0);
  for (const [i, [title, text, file, alt]] of COLUMNS.entries()) {
    if (i) await choose(COLUMNS[i - 1][3]);
    await add('Image');
    await picture(me.files[file], alt);
    await wide(alt, -1, 300, i ? '' : 'pulling a picture to a third');
    if (i) await carry(alt, -1, COLUMNS[i - 1][3], -1, { side: true, held: `picture ${i + 1} carried beside` });
    await me.layout(`picture ${i + 1} in place`);
    await me.see(`picture ${i + 1} in place`);
  }
  await me.cost('2 three pictures side by side');
  for (const [i, [title, text, , alt]] of COLUMNS.entries()) {
    await choose(alt);
    await add('Heading');
    await me.at('after + Block, Heading');
    await words(title);
    await me.key('Escape');
    await me.layout(`heading ${i + 1} added`);
    const pic = await eye(alt);
    await wide(title, -1, pic ? pic.width : 300);
    await carry(title, -1, alt, -1, { dy: (pic?.height ?? 200) + 8, held: `heading ${i + 1} carried` });
    await choose(title);
    await add('Paragraph');
    await words(text);
    await me.key('Escape');
    await wide(text.slice(0, 12), -1, pic ? pic.width : 300);
    const head = await eye(title);
    await carry(text.slice(0, 12), -1, title, -1, { dy: (head?.height ?? 40) + 8 });
    await me.layout(`column ${i + 1} done`);
    await me.see(`column ${i + 1} done`, { full: true });
  }
  await me.cost('3 words in three columns');
  // A quote, the button to my own site, and a form.
  await choose('Action');
  await add('Quote');
  await words('We forgot the time, and nobody minded.');
  await me.key('Escape');
  await choose('Action');
  await me.click('Link text');
  await words('See prices');
  await me.click('Link URL');
  await words('riverboats.example/prices');
  await me.click('Apply');
  await me.wait(500);
  await me.see('address typed as people type it');
  await add('Add Form group');
  await me.see('form added', { full: true });
  await me.layout('the whole page');
  await me.cost('4 quote, button and form');
  await writeFile(join(out, `landing-${site}.json`), await (await fetch(new URL('/api/draft', url))).text());
  await me.open('/live');
  await me.see('what readers get', { full: true });
  await me.size(390);
  await me.wait(400);
  await me.see('what a phone gets', { full: true });
  await me.size(1440);
};
export const article = async (me) => {
  await me.open('/');
  await me.wait(800);
  await me.click('Welcome', { any: true, times: 2, dx: -60 });
  await me.key('Control+a');
  await me.type('How to choose a boat');
  await me.key('Enter');
  await me.key('Control+a');
  await me.type('Three questions are enough.');
  for (const [head, one, two] of [['How far', 'A canoe goes further than you think.', 'Turn round before lunch.'],
    ['How many', 'Two is easy.', 'Five need two boats.']]) {
    await me.key('Escape');
    await me.click('+ Block', { nth: -1 });
    await me.wait(250);
    await me.see('the menu from the panel');
    await me.click('Heading', { role: 'button' });
    await me.wait(700);
    await me.at('new heading');
    await me.type(head);
    await me.key('Enter');
    await me.wait(400);
    await me.at('Enter after a heading');
    await me.type(one);
    await me.key('Enter');
    await me.type(two);
  }
  await me.key('Escape');
  await me.layout('article written');
  await me.see('article written', { full: true });
  await me.clickText('How many');
  await me.wait(300);
  await me.key('Shift+ArrowDown');
  await me.notes('Shift and down once');
  await me.key('Shift+ArrowDown');
  await me.notes('Shift and down twice');
  await me.see('heading and two texts chosen');
  for (const n of [1, 2, 3]) {
    await me.key('Alt+ArrowUp');
    await me.notes(`up ${n}`);
  }
  await me.layout('part moved up');
  await me.see('part moved up', { full: true });
  await me.key('Shift+ArrowUp');
  await me.notes('Shift and up');
  await me.see('Shift and up');
  await me.key('Control+z', 3);
  await me.wait(500);
  await me.layout('three undone');
  await me.click('Return to the top', { any: true, dx: -30 });
  await me.click('Link URL');
  for (const address of ['www.boats.example', 'boats.example/prices', 'boats.example/prices list', 'prices']) {
    await me.click('Link URL');
    await me.key('Control+a');
    await me.type(address);
    await me.click('Apply');
    await me.wait(500);
    await me.see(`address ${address}`);
    await me.log(`ADDRESS "${address}" -> box ${(await me.evaluate(me.controls)).split('\n')
      .find((l) => l.includes('Link URL'))}`);
  }
};
