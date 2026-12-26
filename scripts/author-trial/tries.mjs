// The ways an author might try to put two things side by side, each on a fresh page.
import { hands } from './hands.mjs';

const start = async (me) => { await me.open('/'); await me.wait(800); };
const end = async (me, what) => { await me.layout(what); await me.notes(what); await me.see(what, { full: true }); };
export const sideBySide = {
  text: async (me) => {
    const { wide, carry, write, choose } = hands(me);
    await start(me);
    await choose('Start with');
    await write('Paragraph', 'The second text');
    await wide('Start with', -1, 300);
    await wide('The second', -1, 300);
    await carry('The second', -1, 'Start with', -1, { side: true, held: 'text held beside text' });
    await end(me, 'text beside text');
  },
  lower: async (me) => {
    const { wide, carry, write, choose } = hands(me);
    await start(me);
    await choose('Action');
    await write('Paragraph', 'The first text');
    await write('Paragraph', 'The second text');
    await wide('The first', -1, 300);
    await wide('The second', -1, 300);
    await carry('The second', -1, 'The first', -1, { side: true, held: 'lower text held beside text' });
    await end(me, 'lower text beside text');
  },
  split: async (me) => {
    const { add, carry, wide, choose } = hands(me);
    await start(me);
    await choose('Action');
    await add('Add Split feature');
    await end(me, 'Split feature as it comes');
    await wide('Image', -1, 420);
    await wide('Feature title', -1, 420);
    await wide('Describe the', -1, 420);
    await carry('Image', -1, 'Feature title', -1, { side: true, held: 'its picture held beside its text' });
    await end(me, 'Split feature by hand');
  },
  numbers: async (me) => {
    const { choose, words, write } = hands(me);
    await start(me);
    await choose('Action');
    await write('Paragraph', 'The second text');
    await me.click('Layout');
    await me.wait(400);
    await me.see('the numbers of a block');
    await me.log(`FIELDS ${(await me.evaluate(me.controls)).split('\n').filter((l) => /^input/.test(l)).join(' | ')}`);
    for (const [name, value] of [['Column span', '8'], ['Column', '13'], ['Row', '4']]) {
      if (await me.click(name)) { await words(value); await me.key('Enter'); await me.wait(500); }
      await end(me, `${name} set to ${value}`);
    }
  },
  // Write a heading and go on writing, as on any page.
  heading: async (me) => {
    const { choose, add } = hands(me);
    await start(me);
    await choose('Start with');
    await add('Heading');
    await me.key('Enter');
    await me.key('Control+a');
    await me.type('Opening hours');
    await me.key('Enter');
    await me.type('Nine to five.');
    await me.key('Enter');
    await me.type('Closed on Mondays.');
    await me.key('Escape');
    await end(me, 'wrote on after a heading');
  },
};
