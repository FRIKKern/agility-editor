// A page that is published already, three columns made with the numbers under Layout, and a drag with a normal picture.
import { hands } from './hands.mjs';

const check = async (me, what) => {
  await me.click('Check page');
  await me.wait(12000);
  const said = await me.evaluate(`document.body.innerText.split('\\nProof\\n').at(-1).split('\\nHistory\\n')[0]`);
  await me.log(`CHECK ${what}: ${said.replace(/\s+/g, ' ').slice(0, 420)}`);
  await me.see(what);
};
export const published = async (me) => {
  const { choose, picture, words } = hands(me);
  await me.open('/');
  await me.wait(800);
  await me.click('Welcome', { any: true, times: 2, dx: -60 });
  await words('A quiet day on the river');
  await me.key('Escape');
  await check(me, 'first check');
  await me.click('Publish request');
  await me.wait(1500);
  await me.see('publish pressed');
  await me.log(`PROOF SAYS: ${await me.evaluate(`document.body.innerText.split('\\nProof\\n').at(-1).slice(0, 500)`)}`);
  await me.cost('published the first time');
  await me.open('/');
  await me.wait(1000);
  await me.see('back on a published page');
  await me.clickText('compact page', { times: 2 });
  await me.key('Control+a');
  await me.type('Rent a boat for an hour or a day.');
  await me.key('Escape');
  await choose('Image', 0);
  await picture(me.files.web, 'Four boat houses by the river');
  await me.see('a word and a picture changed');
  await me.open('/live');
  await me.see('what readers get before I publish');
  await me.open('/');
  await me.wait(1000);
  await check(me, 'second check');
  await me.click('Publish request');
  await me.wait(1500);
  await me.see('published again');
  await me.log(`PROOF SAYS: ${await me.evaluate(`document.body.innerText.split('\\nProof\\n').at(-1).slice(0, 500)`)}`);
  await me.cost('corrected and published');
};
export const byNumbers = async (me) => {
  const { choose, write, words } = hands(me);
  await me.open('/');
  await me.wait(800);
  await choose('Action');
  const names = [['Rowing boats', 'Two seats and two oars.'], ['Canoes', 'Light and quick.'],
    ['Small sails', 'For those who want to learn.']];
  for (const pair of names) {
    await write('Heading', pair[0]);
    await write('Paragraph', pair[1]);
  }
  await me.cost('six blocks written');
  const set = async (label, values) => {
    await choose(label);
    if (!await me.where('Column span')) await me.click('Layout');
    await me.wait(300);
    for (const [name, value] of values) {
      await me.click(name, { role: 'input' });
      await words(value);
      await me.key('Enter');
      await me.wait(400);
    }
    await me.notes(`${label} by numbers`);
  };
  for (const [i, pair] of names.entries()) for (const [j, label] of pair.entries()) {
    await set(label, [['Column span', '6'], ['Column', String(3 + i * 7)], ...i ? [['Row', String(10 + j)]] : []]);
    await me.layout(`${label} by numbers`);
  }
  await me.see('three columns by numbers', { full: true });
  await me.cost('three columns by numbers');
  await check(me, 'three columns checked');
  await me.open('/live');
  await me.see('three columns for readers', { full: true });
};
