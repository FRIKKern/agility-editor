// The stories the next run plays. Fifth look: words typed in new blocks, old picture words, fields, undo, moving.
const add = async (me, name) => { await me.click('+ Block'); await me.click(name); await me.wait(600); };
export const stories = {
  'list-slowly': {
    async play(me) {
      await me.open('/');
      await me.clickAt(480, 316);
      await add(me, 'Add List');
      await me.at('after adding');
      await me.type('Strawberries');
      await me.at('after typing');
      await me.see('one word typed');
      await me.key('Enter');
      await me.wait(600);
      await me.at('after Enter');
      await me.see('after enter');
      await me.type('New potatoes');
      await me.see('second word typed');
      await me.click('Welcome', { any: true });
      await me.wait(600);
      await me.see('chose the title');
      await me.click('First point', { any: true, times: 2 });
      await me.at('double-click on a list');
      await me.click('New potatoes', { any: true, times: 2 });
      await me.at('double-click on a list item');
      await me.see('double clicked a list item');
    },
  },
  'paragraph-at-once': {
    async play(me) {
      await me.open('/');
      await me.clickAt(480, 316);
      await add(me, 'Paragraph');
      await me.at('after adding a paragraph');
      await me.type('The market opens at nine.');
      await me.see('typed at once');
      await me.key('Escape');
      await add(me, 'Heading');
      await me.at('after adding a heading');
      await me.type('Opening hours');
      await me.see('typed in the heading');
      await me.key('Escape');
      await add(me, 'Action');
      await me.at('after adding an action');
      await me.type('See the map');
      await me.see('typed in the action');
      await me.key('Escape');
      await me.see('after escape', { full: true });
    },
  },
  'old-picture-words': {
    async play(me) {
      await me.open('/');
      await me.clickAt(720, 600);
      me.choose(me.files.small);
      await me.click('Choose image');
      await me.wait(1500);
      await me.see('own picture');
      await me.clickAt(1380, 400);
      await add(me, 'Image');
      await me.see('empty picture');
      await me.clickAt(1380, 400);
      await add(me, 'Add Form group');
      await me.see('form');
      await me.click('Check page');
      await me.wait(16000);
      await me.see('checked', { full: true });
      await me.open('/live');
      await me.see('live', { full: true });
    },
  },
  'drag-field-undo': {
    async play(me) {
      await me.open('/');
      await me.drag([480, 260], [480, 335], { drop: false });
      await me.see('dragging the title');
      await me.mouse('mouseReleased', 480, 335, { button: 'left', clickCount: 1 });
      await me.wait(600);
      await me.see('title dropped');
      await me.click('Undo');
      await me.see('undone');
      await me.clickAt(480, 316);
      await me.click('Field name');
      await me.see('field panel');
      await me.click('Use “Body”');
      await me.wait(300);
      await me.see('used suggestion');
      await me.click('Add field and fill this block');
      await me.wait(900);
      await me.see('field added', { full: true });
      await me.clickAt(480, 316, { times: 2 });
      await me.at('double-click on a filled text');
      await me.see('double clicked the filled text');
      await me.reload();
      await me.see('reloaded', { full: true });
    },
  },
  'first-page-phone': {
    width: 390,
    async play(me) {
      await me.open('/');
      await me.click('Start with a shape', { any: true });
      await me.see('tapped the lead');
      await me.clickAt(120, 376, { times: 2 });
      await me.at('double tap');
      await me.see('double tapped the lead');
      await add(me, 'Add List');
      await me.see('list added');
      await me.click('Email');
      await me.wait(700);
      await me.see('email', { full: true });
    },
  },
};
