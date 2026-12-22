// The stories the next run plays. Fourth look: which part of a line opens on a double-click, and where words get lost.
const LEAD = 'Start with a shape';
export const stories = {
  'where-double-click-opens': {
    async play(me) {
      for (const x of [470, 600, 680, 700, 710, 720, 730, 740, 760, 860]) {
        await me.open('/');
        await me.clickAt(x, 316, { times: 2 });
        await me.wait(500);
        await me.at(`double-click at x=${x}`);
        if (x === 470 || x === 720) await me.see(`x ${x}`);
      }
    },
  },
  'panel-without-apply': {
    async play(me) {
      await me.open('/');
      await me.click(LEAD, { any: true });
      await me.click('Text', { role: 'textarea' });
      await me.key('Control+a');
      await me.type('I wrote this in the panel and did not press Apply.');
      await me.see('written in the panel');
      await me.click('Welcome', { any: true });
      await me.see('then chose the title');
      await me.click(LEAD, { any: true });
      await me.see('back on the lead');
      await me.click('Text', { role: 'textarea' });
      await me.key('Control+a');
      await me.type('Second try, then Email.');
      await me.click('Email');
      await me.wait(600);
      await me.see('then chose email');
      await me.click('Web');
      await me.click('Check page');
      await me.wait(14000);
      await me.see('then checked');
      await me.reload();
      await me.see('then reloaded');
    },
  },
  'writing-interrupted': {
    async play(me) {
      const write = async (words) => {
        await me.clickAt(480, 316, { times: 2 });
        await me.wait(400);
        await me.key('Control+a');
        await me.type(words);
      };
      await me.open('/');
      await write('Half a sentence, then Check page');
      await me.click('Check page');
      await me.wait(14000);
      await me.see('check page while writing');
      await write('Half a sentence, then Email');
      await me.click('Email');
      await me.wait(600);
      await me.see('email while writing');
      await me.click('Web');
      await write('Half a sentence, then reload');
      await me.reload();
      await me.see('reload while writing');
      await write('Half a sentence, then a new block');
      await me.click('+ Block');
      await me.click('Paragraph');
      await me.wait(500);
      await me.see('new block while writing');
      await me.type('Typed at once in the new paragraph');
      await me.see('typed at once');
      await me.click('More');
      await me.click('Reset');
      await me.wait(900);
      await me.see('reset pressed');
      await me.key('Control+z');
      await me.wait(600);
      await me.see('undo after reset');
    },
  },
  'list-form': {
    async play(me) {
      await me.open('/');
      await me.clickAt(480, 316);
      await me.click('+ Block');
      await me.click('Add List');
      await me.wait(700);
      await me.see('list added');
      await me.type('Strawberries');
      await me.key('Enter');
      await me.type('New potatoes');
      await me.see('list typed');
      await me.key('Escape');
      await me.click('+ Block');
      await me.click('Add Form group');
      await me.wait(700);
      await me.see('form added');
      await me.see('whole', { full: true });
    },
  },
  move: {
    async play(me) {
      await me.open('/');
      await me.clickAt(480, 316);
      await me.key('Alt+ArrowDown');
      await me.wait(400);
      await me.see('lead moved by keys');
      await me.key('Control+z');
      await me.drag([480, 260], [480, 500], { drop: false });
      await me.see('dragging the title');
      await me.mouse('mouseReleased', 480, 500, { button: 'left', clickCount: 1 });
      await me.wait(600);
      await me.see('title dropped');
      await me.click('Compact');
      await me.wait(600);
      await me.see('compact');
      await me.click('375 px');
      await me.wait(600);
      await me.see('at 375');
    },
  },
};
