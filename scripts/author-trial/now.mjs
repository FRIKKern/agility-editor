// The stories the next run plays. Eighth look: second sightings, two pictures, a field, the keyboard, the phone.
const add = async (me, name) => { await me.click('+ Block'); await me.click(name); await me.wait(700); };
const TITLE = 'Welcome', LEAD = 'Start with a shape';
export const stories = {
  'two-pictures': {
    async play(me) {
      await me.open('/');
      await me.clickAt(720, 600);
      me.choose(me.files.web);
      await me.click('Choose image');
      await me.wait(2500);
      await me.see('first web photo');
      await add(me, 'Image');
      me.choose(me.files.web2);
      await me.click('Choose image');
      await me.wait(2500);
      await me.see('second web photo');
      me.choose(me.files.photo);
      await me.click('Choose image');
      await me.wait(4000);
      await me.see('phone photo');
    },
  },
  'drop-and-paste': {
    async play(me) {
      await me.open('/');
      await me.click(TITLE, { any: true, dx: -200 });
      await me.type('Typed after one click');
      await me.see('typed after one click');
      await me.key('Escape');
      await me.paste('plain');
      await me.see('pasted on a chosen block');
      await me.clickAt(480, 316, { times: 2 });
      await me.key('Control+a');
      await me.paste('web');
      await me.key('Escape');
      await me.wait(400);
      await me.see('web page pasted');
      await me.clickAt(480, 316, { times: 2 });
      await me.key('Control+a');
      await me.paste('word');
      await me.key('Escape');
      await me.wait(400);
      await me.see('word pasted');
      await me.dropFile(me.files.small, 720, 700);
      await me.see('file dropped');
    },
  },
  field: {
    async play(me) {
      await me.open('/');
      await me.clickAt(480, 316);
      await me.click('Use “Body”');
      await me.click('Add field and fill this block');
      await me.wait(900);
      await me.click('Show document field');
      await me.wait(500);
      await me.see('after show document field');
      await me.key('Enter');
      await me.wait(500);
      await me.see('field list open');
      await me.key('Escape');
      await me.click('Edit paragraph');
      await me.wait(600);
      await me.at('after Edit paragraph');
      await me.see('edit paragraph');
      await me.key('Escape');
      await me.click('Check page');
      await me.wait(16000);
      await me.see('checked', { full: true });
      await me.click('Email');
      await me.wait(900);
      await me.see('email', { full: true });
      await me.open('/live');
      await me.see('live');
    },
  },
  button: {
    async play(me) {
      await me.open('/');
      await me.click('Return to the top', { any: true, dx: -30 });
      await me.wait(500);
      await me.see('button chosen');
      await me.click('Link text');
      await me.key('Control+a');
      await me.type('See the map of stalls');
      await me.click('Link URL');
      await me.key('Control+a');
      await me.type('market.example/map');
      await me.click('Apply');
      await me.wait(700);
      await me.see('address without https');
      await me.click('Check page');
      await me.wait(16000);
      await me.see('checked');
    },
  },
  keyboard: {
    async play(me) {
      await me.open('/');
      await me.key('Tab', 11);
      await me.at('on the page');
      await me.key('ArrowDown');
      await me.at('arrow down');
      await me.key('Enter');
      await me.at('enter');
      await me.key('Control+a');
      await me.type('Written with the keyboard only.');
      await me.key('Enter');
      await me.wait(500);
      await me.type('A second paragraph.');
      await me.key('Escape');
      await me.wait(400);
      await me.key('Alt+ArrowDown');
      await me.wait(400);
      await me.at('moved down');
      await me.see('written and moved');
      await me.key('Control+z', 3);
      await me.wait(500);
      await me.see('undone three');
      await me.key('Shift+Tab', 8);
      await me.at('back to the bar');
    },
  },
  phone: {
    width: 390,
    async play(me) {
      await me.open('/');
      await me.click(TITLE, { any: true, times: 2, dx: -80 });
      await me.wait(400);
      await me.at('double tap on the title');
      await me.key('Control+a');
      await me.type('The Saturday market');
      await me.see('title typed');
      await me.key('Escape');
      await add(me, 'Add List');
      await me.see('list added');
      await me.click('Item 1');
      await me.key('Control+a');
      await me.type('Strawberries');
      await me.click('Apply');
      await me.wait(600);
      await me.see('list applied');
      await me.click('Check page');
      await me.wait(16000);
      await me.see('checked');
      await me.click('Email');
      await me.wait(800);
      await me.see('email');
      await me.click('Terminal');
      await me.wait(800);
      await me.see('terminal');
      await me.open('/live');
      await me.see('live', { full: true });
    },
  },
  'phone-layout': {
    async play(me) {
      await me.open('/');
      await me.click('Compact');
      await me.wait(600);
      await me.click(LEAD, { any: true, dx: -60 });
      await me.key('Alt+ArrowDown');
      await me.wait(500);
      await me.see('moved on the phone layout');
      await me.click('Wide');
      await me.wait(600);
      await me.see('back to wide');
      await me.clickAt(720, 600);
      await me.key('Shift+ArrowLeft', 3);
      await me.wait(500);
      await me.see('picture made narrower');
      await me.click('Compact');
      await me.wait(600);
      await me.see('phone after narrower');
    },
  },
};
