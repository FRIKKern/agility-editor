// The stories the next run plays. Second look: how to begin, the menus, and the first words.
export const stories = {
  menus: {
    async play(me) {
      await me.open('/');
      await me.click('More');
      await me.see('more menu');
      await me.key('Escape');
      await me.click('+ Block');
      await me.see('block menu');
      await me.key('Escape');
      await me.click('Grid guides');
      await me.see('grid guides on');
      await me.click('Live page');
      await me.see('after live page');
    },
  },
  write: {
    async play(me) {
      await me.open('/');
      // An author clicks the title once and types.
      await me.click('Welcome', { any: true });
      await me.see('title clicked once');
      await me.type('Saturday market');
      await me.see('typed after one click');
      await me.key('Escape');
      await me.click('Welcome', { any: true, times: 2 });
      await me.see('title double clicked');
      await me.key('Control+a');
      await me.type('The Saturday market by the river');
      await me.see('title typed');
      await me.clickAt(1300, 600);
      await me.see('clicked beside the page');
      await me.click('Start with a shape', { any: true, times: 2 });
      await me.key('Control+a');
      await me.type('Thirty growers, one square and the best strawberries of the year.');
      await me.key('Enter');
      await me.see('lead typed then enter');
      await me.type('The market opens at nine every Saturday, rain or shine.');
      await me.key('Enter');
      await me.type('Bring a bag and some change.');
      await me.key('Enter');
      await me.see('two paragraphs');
      await me.key('Escape');
      await me.see('after escape');
      await me.click('Live page');
      await me.wait(800);
      await me.open('/live');
      await me.see('live', { full: true });
    },
  },
  'empty-it': {
    async play(me) {
      await me.open('/');
      await me.clickAt(720, 600);
      await me.see('image clicked');
      await me.key('Delete');
      await me.see('image deleted');
      await me.click('Return to the top', { any: true });
      await me.see('button clicked');
      await me.key('Delete');
      await me.click('Start with a shape', { any: true });
      await me.key('Delete');
      await me.click('Welcome', { any: true });
      await me.key('Delete');
      await me.see('all deleted');
      await me.type('Hello');
      await me.see('typed on the empty page');
      await me.key('Control+z', 4);
      await me.see('undone');
    },
  },
  paste: {
    async play(me) {
      await me.open('/');
      await me.click('Start with a shape', { any: true, times: 2 });
      await me.key('Control+a');
      await me.paste('plain');
      await me.see('plain pasted');
      await me.key('Control+Enter');
      await me.see('plain saved');
      await me.click('+ Block');
      await me.click('Paragraph');
      await me.see('new paragraph');
      await me.key('Enter');
      await me.key('Control+a');
      await me.paste('word');
      await me.see('word pasted');
      await me.key('Control+Enter');
      await me.see('word saved', { full: true });
    },
  },
};
