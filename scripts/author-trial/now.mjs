// The stories the next run plays. Third look: does a double-click open the words, then pictures, blocks and the check.
const opens = (words, then) => ({
  async play(me) {
    await me.open('/');
    await me.click(words, { any: true, times: 2 });
    await me.wait(800);
    await me.see('double clicked');
    await then?.(me);
  },
});
export const stories = {
  'open-lead': opens('Start with a shape', async (me) => {
    await me.key('Control+a');
    await me.type('Thirty growers, one square.');
    await me.see('typed');
    await me.key('Escape');
    await me.click('Start with a shape', { any: true, times: 2 });
    await me.wait(800);
    await me.see('second double click');
  }),
  'open-title': opens('Welcome', async (me) => {
    await me.key('Escape');
    await me.click('Start with a shape', { any: true, times: 2 });
    await me.wait(800);
    await me.see('then the lead');
  }),
  picture: {
    async play(me) {
      await me.open('/');
      await me.click('A triangle', { any: true });
      await me.click('Alt text');
      await me.see('picture chosen');
      me.choose(me.files.small);
      await me.click('Choose image');
      await me.wait(1500);
      await me.see('own picture chosen');
      await me.click('Alt text');
      await me.key('Control+a');
      await me.type('Four market stalls with red, yellow, green and blue roofs.');
      await me.click('Apply');
      await me.wait(800);
      await me.see('described and applied');
      await me.click('+ Block');
      await me.click('Image', { role: 'button' });
      await me.wait(600);
      await me.see('second image block');
      me.choose(me.files.photo);
      await me.click('Choose image');
      await me.wait(5000);
      await me.see('phone photo chosen');
      await me.click('Apply');
      await me.wait(2500);
      await me.see('phone photo applied');
    },
  },
  blocks: {
    async play(me) {
      await me.open('/');
      await me.click('Start with a shape', { any: true });
      for (const name of ['Quote', 'Add List', 'Add Form group']) {
        await me.click('+ Block');
        await me.click(name);
        await me.wait(600);
        await me.see(`added ${name}`);
      }
      await me.see('whole', { full: true });
      await me.click('Layout');
      await me.see('layout');
    },
  },
  check: {
    async play(me) {
      await me.open('/');
      await me.click('Email');
      await me.wait(600);
      await me.see('email');
      await me.click('Terminal');
      await me.wait(600);
      await me.see('terminal');
      await me.click('Web');
      await me.click('Check page');
      await me.wait(900);
      await me.see('checking');
      await me.wait(15000);
      await me.see('checked', { full: true });
      await me.click('Publish request');
      await me.wait(900);
      await me.see('publish pressed');
    },
  },
};
