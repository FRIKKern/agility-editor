// The stories the next run plays. Ninth look: everything seen once is played again.
const add = async (me, name) => { await me.click('+ Block'); await me.click(name); await me.wait(700); };
const LEAD = 'Start with a shape';
const check = async (me, what) => {
  await me.click('Check page');
  await me.wait(18000);
  const said = await me.evaluate(`document.body.innerText.split('\\nProof\\n').at(-1).split('\\nHistory\\n')[0]`);
  await me.log(`CHECK ${what}: ${said.replace(/\s+/g, ' ').slice(0, 420)}`);
  await me.see(what);
};
const fill = async (me) => {
  await me.clickAt(480, 316);
  await me.click('Use “Body”');
  await me.click('Add field and fill this block');
  await me.wait(900);
};
export const stories = {
  'field-then-check': {
    async play(me) {
      await me.open('/');
      await check(me, 'before the field');
      await fill(me);
      await check(me, 'after the field');
      await check(me, 'checked again');
      await me.click('Stop filling this block');
      await me.wait(700);
      await check(me, 'after stop filling');
    },
  },
  'field-words': {
    async play(me) {
      await me.open('/');
      await fill(me);
      await me.click('Edit paragraph');
      await me.wait(500);
      await me.key('Control+a');
      await me.type('Words changed in the field.');
      await me.see('field words typed');
      await me.click('Apply paragraph');
      await me.wait(800);
      await me.see('field words applied');
      await check(me, 'checked');
      await me.open('/live');
      await me.see('live');
    },
  },
  'field-on-the-title': {
    async play(me) {
      await me.open('/');
      await me.clickAt(480, 260);
      await me.click('Field name');
      await me.type('headline');
      await me.click('Field title');
      await me.type('Headline');
      await me.click('Add field and fill this block');
      await me.wait(900);
      await me.see('title filled');
      await check(me, 'checked');
    },
  },
  'web-address': {
    async play(me) {
      await me.open('/');
      await me.click('Return to the top', { any: true, dx: -30 });
      await me.click('Link URL');
      await me.key('Control+a');
      await me.type('market.example/map');
      await me.clickAt(720, 200);
      await me.wait(700);
      await me.see('chose another block');
      await me.click('Return to the top', { any: true, dx: -30 });
      await me.wait(500);
      await me.see('back on the button');
      await check(me, 'checked');
    },
  },
  'phone-order': {
    async play(me) {
      await me.open('/');
      await me.click('Compact');
      await me.wait(600);
      await me.click(LEAD, { any: true, dx: -60 });
      await me.drag([560, 317], [560, 480]);
      await me.wait(500);
      await me.see('dragged on the phone layout');
      await me.click('Undo');
      await me.wait(500);
      await me.key('Alt+ArrowDown');
      await me.click('Wide');
      await me.wait(600);
      await me.see('wide after moving on phone');
      await me.click('Layout');
      await me.see('layout panel', { full: true });
    },
  },
  'drop-list-again': {
    async play(me) {
      await me.open('/');
      await me.dropFile(me.files.small, 720, 600);
      await me.see('file dropped on the picture');
      await me.clickAt(480, 316);
      await add(me, 'Add List');
      await me.click('Second point', { any: true, times: 2, dx: -400 });
      await me.wait(500);
      await me.at('double-click on the second point');
      await me.see('double clicked the second point');
      await add(me, 'Add Metric strip');
      await me.see('metric strip', { full: true });
    },
  },
  'finish-and-publish': {
    async play(me) {
      await me.open('/');
      await me.clickAt(480, 260, { times: 2 });
      await me.wait(300);
      await me.key('Control+a');
      await me.type('The Saturday market');
      await me.key('Enter');
      await me.wait(500);
      await me.key('Control+a');
      await me.type('Thirty growers in one square.');
      await me.key('Escape');
      await me.wait(500);
      await check(me, 'sample picture and button left');
      await me.click('Publish request');
      await me.wait(900);
      await me.see('publish pressed');
      await me.open('/live');
      await me.open('/');
      await me.see('came back');
      await me.click('Undo');
      await me.wait(500);
      await me.see('undo after coming back');
    },
  },
};
