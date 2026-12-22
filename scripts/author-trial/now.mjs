// The stories the next run plays. Sixth look: the whole article, a long undo, a field, the keyboard alone, the phone.
const add = async (me, name) => { await me.click('+ Block'); await me.click(name); await me.wait(600); };
const write = async (me, old, words) => {
  await me.click(old, { any: true, times: 2, dx: -40 });
  await me.wait(300);
  await me.key('Control+a');
  await me.type(words);
};
export const stories = {
  article: {
    async play(me) {
      await me.open('/');
      await write(me, 'Welcome', 'The Saturday market by the river');
      await me.key('Enter');
      await me.wait(500);
      await me.at('Enter after the title');
      await me.key('Control+a');
      await me.type('Thirty growers, one square and the best strawberries of the year.');
      for (const words of ['The market opens at nine every Saturday, rain or shine.',
        'Bring a bag and some change.', 'Dogs are welcome on a lead.', 'The last stall closes at two.',
        'Come early for the bread.']) { await me.key('Enter'); await me.wait(500); await me.type(words); }
      await me.key('Escape');
      await me.wait(500);
      await me.see('title lead and five paragraphs', { full: true });
      await add(me, 'Quote');
      await me.type('We pick at five and sell at nine.');
      await me.key('Escape');
      await me.wait(400);
      await add(me, 'Add List');
      for (const [i, words] of ['Strawberries', 'New potatoes', 'Goat cheese'].entries()) {
        await me.click(`Item ${i + 1}`);
        await me.key('Control+a');
        await me.type(words);
      }
      await me.click('Apply');
      await me.wait(600);
      await me.see('quote and list');
      await write(me, 'Return to the top', 'See the map of stalls');
      await me.key('Enter');
      await me.wait(500);
      await me.see('button named');
      await add(me, 'Add Form group');
      await me.see('form panel');
      await me.see('whole article', { full: true });
      await me.click('Check page');
      await me.wait(16000);
      await me.see('checked', { full: true });
      await me.click('Email');
      await me.wait(900);
      await me.see('email', { full: true });
      await me.click('Terminal');
      await me.wait(900);
      await me.see('terminal', { full: true });
      await me.click('Web');
      await me.click('Compact');
      await me.wait(600);
      await me.see('phone layout', { full: true });
      await me.click('Wide');
      for (let i = 0; i < 30; i++) await me.click('Undo');
      await me.see('undone thirty times', { full: true });
      await me.reload();
      for (let i = 0; i < 30; i++) await me.click('Redo');
      await me.see('reloaded and redone', { full: true });
      await me.open('/live');
      await me.see('live', { full: true });
    },
  },
  'field-change': {
    async play(me) {
      await me.open('/');
      await me.clickAt(480, 316);
      await me.click('Use “Body”');
      await me.click('Add field and fill this block');
      await me.wait(900);
      await me.click('Show document field');
      await me.wait(600);
      await me.at('show document field');
      await me.see('document field shown');
      await me.clickAt(480, 316, { times: 2 });
      await me.see('double clicked where the text was');
      await me.click('Start with a shape', { any: true, times: 2, dx: -60 });
      await me.wait(500);
      await me.at('double-click on the filled text');
      await me.see('double clicked the filled text');
      await me.type('Words from the field');
      await me.see('typed on the filled text');
      await me.click('Stop filling this block');
      await me.wait(600);
      await me.see('stopped filling');
    },
  },
  'type-in-new-again': {
    async play(me) {
      await me.open('/');
      for (const name of ['Heading', 'Action', 'Paragraph']) {
        await add(me, name);
        await me.type('Opening hours today');
        await me.see(`typed in new ${name}`);
        await me.key('Escape');
      }
    },
  },
  'paste-in-text': {
    async play(me) {
      await me.open('/');
      for (const source of ['plain', 'word', 'web']) {
        await me.clickAt(480, 316, { times: 2 });
        await me.wait(300);
        await me.key('Control+a');
        await me.paste(source);
        await me.see(`${source} pasted`);
        await me.key('Escape');
        await me.wait(400);
        await me.see(`${source} saved`, { full: true });
      }
    },
  },
  'keyboard-only': {
    async play(me) {
      await me.open('/');
      for (let i = 0; i < 24; i++) { await me.key('Tab'); await me.at(`tab ${i + 1}`); }
      await me.see('after tabs');
    },
  },
};
