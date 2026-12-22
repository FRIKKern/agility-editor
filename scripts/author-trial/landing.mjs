// A landing page from start to end, then a change of mind, the phone, the email and publishing.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { hands } from './hands.mjs';

const COLUMNS = [['Rowing boats', 'Two seats, two oars and a basket for lunch.', 'web', 'Red roofs by the water'],
  ['Canoes', 'Light, quick and easy to carry over the bank.', 'web2', 'Four stalls in the sun'],
  ['Small sails', 'For those who have done it before, or want to learn.', 'small', 'A row of coloured tents']];
/** Swap two columns, one wider, a fourth in and out, a heading with its text, a larger picture, undo and redo. */
async function mind(me) {
  const { eye, choose, wide, carry, write, place, gather } = hands(me);
  const [one, two, three] = COLUMNS.map(([title, text, , alt]) => [alt, title, text.slice(0, 12)]);
  await me.open('/');
  await me.wait(1000);
  await me.layout('before the change of mind');
  const home = await eye(one[0]), away = await eye(two[0]);
  await gather(...one);
  await me.see('a column gathered');
  if (home && away) {
    await carry(one[0], -1, two[0], -1, { held: 'column one carried over column two' });
    await me.layout('column one let go on column two');
    await me.see('column one let go on column two');
    await gather(...two);
    const now = await eye(two[0]);
    await me.drag([now.left + 60, now.top + 16], [now.left + 60 - (away.left - home.left), now.top + 16]);
    await me.wait(600);
  }
  await me.layout('two columns swapped');
  await me.see('two columns swapped', { full: true });
  await me.cost('5 swap two columns');
  await wide(three[0], -1, 460);
  await me.layout('one column wider');
  await me.see('one column wider', { full: true });
  await me.cost('6 one wider');
  await choose(three[2]);
  await write('Paragraph', 'Motor boats. Not yet.');
  await wide('Motor boats', -1, 220);
  await place('Motor boats', three[2], { side: true });
  await me.layout('a fourth column');
  await me.see('a fourth column', { full: true });
  await choose('Motor boats');
  await me.key('Delete');
  await me.wait(500);
  await me.layout('the fourth taken out');
  await me.cost('7 a fourth in and out');
  await gather(two[1], two[2]);
  await me.key('Alt+ArrowDown');
  await me.wait(400);
  await me.notes('heading and text down');
  await me.layout('heading and text down');
  await me.see('heading and text down', { full: true });
  await wide('The river', -1, 700);
  await me.layout('big picture smaller');
  await me.cost('8 heading with text, and the picture');
  for (let i = 1; i <= 5; i++) { await me.key('Control+z'); await me.wait(350); await me.notes(`undo ${i}`); }
  await me.layout('five undone');
  for (let i = 1; i <= 3; i++) { await me.key('Control+Shift+z'); await me.wait(350); await me.notes(`redo ${i}`); }
  await me.layout('three redone');
  await me.see('five undone and three redone', { full: true });
  await me.cost('9 undo and redo');
}
async function phone(me) {
  const { choose } = hands(me);
  await me.click('Compact');
  await me.wait(800);
  await me.layout('the phone');
  await me.see('the phone', { full: true });
  await choose('Quote');
  await me.key('Alt+ArrowUp', 3);
  await me.wait(500);
  await me.notes('quote up on the phone');
  await me.layout('the phone after the move');
  await me.see('quote moved on the phone', { full: true });
  await me.click('Wide');
  await me.wait(800);
  await me.layout('back on the desktop');
  await me.see('back on the desktop', { full: true });
  for (const surface of ['Email', 'Terminal']) {
    await me.click(surface);
    await me.wait(1500);
    await me.see(`${surface} of the landing page`);
  }
  await me.click('Web');
  await me.cost('10 phone, email and terminal');
}
const check = async (me, what) => {
  await me.click('Check page');
  await me.wait(16000);
  const said = await me.evaluate(`document.body.innerText.split('\\nProof\\n').at(-1).split('\\nHistory\\n')[0]`);
  await me.log(`CHECK ${what}: ${said.replace(/\s+/g, ' ').slice(0, 900)}`);
  await me.see(what);
  await me.click('Publish request');
  await me.wait(1000);
  await me.see(`${what} and publish pressed`);
};
/** Publishes, then comes back to correct a word and change a picture. */
async function publish(me) {
  const { choose, picture } = hands(me);
  await check(me, 'landing page checked');
  await me.clickText('nobody minded', { times: 2 });
  await me.key('Control+a');
  await me.type('We forgot the time, and nobody noticed.');
  await me.key('Escape');
  await choose('Small sails');
  await choose('A row of coloured');
  await picture(me.files.web2, 'Four stalls in June');
  await me.see('corrected after publishing');
  await check(me, 'corrected page checked');
  await me.cost('11 publish, correct and publish again');
}
export const landing = async (me, { url, out, site }) => {
  const { eye, choose, wide, add, words, picture, write, place } = hands(me);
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
  for (const [i, [, , file, alt]] of COLUMNS.entries()) {
    if (i) await choose(COLUMNS[i - 1][3]);
    await add('Image');
    await picture(me.files[file], alt);
    await wide(alt, -1, 300);
    if (i) await place(alt, COLUMNS[i - 1][3], { side: true });
  }
  await me.layout('three pictures');
  await me.see('three pictures', { full: true });
  await me.cost('2 three pictures side by side');
  for (const [title, text, , alt] of COLUMNS) {
    await choose(alt);
    await write('Heading', title);
    const pic = await eye(alt), third = pic?.width ?? 300;
    await wide(title, -1, third);
    await place(title, alt, { dy: (pic?.height ?? 200) + 8 });
    await choose(title);
    await write('Paragraph', text);
    const start = text.slice(0, 12);
    await wide(start, -1, third);
    await place(start, title, { dy: ((await eye(title))?.height ?? 40) + 8 });
    await me.layout(`${title} done`);
    await me.see(`${title} done`, { full: true });
  }
  await me.cost('3 words in three columns');
  // A quote, the button to my own site, and a form.
  await choose('Action');
  await write('Quote', 'We forgot the time, and nobody minded.');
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
  for (const [box, text] of [['Title', 'Ask us'], ['Intro', 'We answer the same day.'],
    ['Field 1 label', 'Your question']]) { await me.click(box); await words(text); }
  await me.click('Apply');
  await me.wait(500);
  await me.see('form filled in');
  await writeFile(join(out, `landing-${site}.json`), await (await fetch(new URL('/api/draft', url))).text());
  await me.open('/live');
  await me.see('what readers get', { full: true });
  await me.size(390);
  await me.wait(400);
  await me.see('what a phone gets', { full: true });
  await me.size(1440);
  await mind(me);
  await phone(me);
  await publish(me);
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
    await me.click('+ Block after this one');
    await me.wait(250);
    await me.see('the menu from the panel');
    await me.click('Heading', { role: 'button' });
    await me.wait(700);
    await me.at('new heading');
    await me.key('Enter');
    await me.key('Control+a');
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
  await me.key('Escape');
  await hands(me).choose('Action');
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
