// The stories the next run plays. Seventh look: typing at once in every new block, leaving while writing, the phone.
const add = async (me, name) => { await me.click('+ Block'); await me.click(name); await me.wait(600); };
const NEW = ['Heading', 'Paragraph', 'Image', 'Quote', 'Action', 'Add Hero', 'Add Split feature', 'Add Callout card',
  'Add Metric strip', 'Add List', 'Add Form group'];
const typed = (name) => [`new-${name.replace('Add ', '').replace(/ /g, '-').toLowerCase()}`, {
  async play(me) {
    await me.open('/');
    await add(me, name);
    await me.at(`NEW ${name}, before typing`);
    await me.type('Opening hours today');
    await me.at(`NEW ${name}, after typing`);
    await me.see('typed at once');
    await me.key('Escape');
    await me.wait(500);
    await me.history(`NEW ${name}, after Escape`);
    await me.click('Undo');
    await me.wait(500);
    await me.history(`NEW ${name}, after one Undo`);
    await me.see('one undo');
  },
}];
export const stories = {
  ...Object.fromEntries(NEW.map(typed)),
  leaving: {
    async play(me) {
      const write = async (words) => {
        await me.clickAt(480, 316, { times: 2 });
        await me.wait(400);
        await me.key('Control+a');
        await me.type(words);
      };
      await me.open('/');
      await write('I was writing when I pressed reload and then Cancel');
      me.tab.state.leave = false;
      await me.reload();
      await me.see('reload then cancel');
      me.tab.state.leave = true;
      await me.reload();
      await me.see('reload then leave');
      await me.clickAt(480, 316);
      await me.click('Text', { role: 'textarea' });
      await me.key('Control+a');
      await me.type('In the panel when I pressed reload');
      await me.reload();
      await me.see('reload with panel words');
    },
  },
  phone: {
    width: 390,
    async play(me) {
      await me.open('/');
      await me.click('+ Block');
      await me.see('block menu');
      await me.click('Add List');
      await me.wait(700);
      await me.see('after add list');
      await me.click('+ Block');
      await me.click('Paragraph');
      await me.wait(700);
      await me.type('Typed on the phone');
      await me.see('after add paragraph');
      await me.click('Check page');
      await me.wait(15000);
      await me.see('checked');
      await me.open('/live');
      await me.see('live', { full: true });
    },
  },
};
