// The finds of the author trial, one story each, so anyone can play them again and look at the pictures.
const LEAD = 'Start with a shape';
const add = async (me, name) => { await me.click('+ Block'); await me.click(name); await me.wait(700); };
const story = (play) => ({ play: async (me) => { await me.open('/'); await play(me); } });
const rewrite = async (me, y, words) => {
  await me.clickAt(480, y, { times: 2 });
  await me.wait(300);
  await me.key('Control+a');
  await me.type(words);
};
const check = async (me, what) => {
  await me.click('Check page');
  await me.wait(18000);
  const said = await me.evaluate(`document.body.innerText.split('\\nProof\\n').at(-1).split('\\nHistory\\n')[0]`);
  await me.log(`CHECK ${what}: ${said.replace(/\s+/g, ' ').slice(0, 300)}`);
  await me.see(what);
};
const fillLead = async (me) => {
  await me.click(LEAD, { any: true, dx: -200 });
  await me.click('Use “Body”');
  await me.click('Add field and fill this block');
  await me.wait(900);
};

export const stories = {
  'typing-in-a-new-block': story(async (me) => {
    for (const name of ['Paragraph', 'Heading', 'Action', 'Add List']) {
      await add(me, name);
      await me.type('Opening hours today');
      await me.see(`typed in new ${name}`);
      await me.key('Escape');
    }
  }),
  'lead-from-field-blocks-check': story(async (me) => {
    await check(me, 'before the field');
    await fillLead(me);
    await me.see('lead filled from Body');
    await check(me, 'after the field');
    await check(me, 'checked again as told');
    await me.click('Stop filling this block');
    await me.wait(800);
    await check(me, 'after stop filling');
  }),
  'title-from-field-goes-empty': story(async (me) => {
    await me.clickAt(480, 260);
    await me.click('Field name');
    await me.type('headline');
    await me.click('Field title');
    await me.type('Headline');
    await me.click('Add field and fill this block');
    await me.wait(900);
    await me.see('title filled', { full: true });
    await me.click('Show document field');
    await me.wait(500);
    await me.see('looking for the words');
    await me.open('/live');
    await me.see('live page');
  }),
  'two-photos': story(async (me) => {
    await me.clickAt(720, 600);
    me.choose(me.files.web);
    await me.click('Choose image');
    await me.wait(2500);
    await me.see('first photo keeps the old words');
    await add(me, 'Image');
    me.choose(me.files.web2);
    await me.click('Choose image');
    await me.wait(2500);
    await me.see('second photo refused');
  }),
  'phone-photo': story(async (me) => {
    await me.clickAt(720, 600);
    me.choose(me.files.photo);
    await me.click('Choose image');
    await me.wait(4000);
    await me.see('phone photo refused');
  }),
  'phone-order-changes-wide': story(async (me) => {
    await me.see('wide before');
    await me.click('Compact');
    await me.wait(600);
    await me.click(LEAD, { any: true, dx: -60 });
    await me.key('Alt+ArrowDown');
    await me.wait(500);
    await me.see('moved on compact');
    await me.click('Wide');
    await me.wait(600);
    await me.see('wide after', { full: true });
  }),
  'paste-from-word': story(async (me) => {
    await rewrite(me, 316, 'x');
    await me.key('Control+a');
    await me.paste('word');
    await me.key('Escape');
    await me.wait(500);
    await me.see('pasted from Word');
  }),
  'samples-pass-the-check': story(async (me) => {
    await rewrite(me, 260, 'The Saturday market');
    await me.key('Escape');
    await rewrite(me, 316, 'Thirty growers in one square.');
    await me.key('Escape');
    await me.wait(400);
    await check(me, 'sample picture and button pass');
    await me.click('Publish request');
    await me.wait(900);
    await me.see('publish pressed');
  }),
  'wrong-address-passes-the-check': story(async (me) => {
    await me.click('Return to the top', { any: true, dx: -30 });
    await me.click('Link URL');
    await me.key('Control+a');
    await me.type('market.example/map');
    await me.click('Apply');
    await me.wait(600);
    await check(me, 'marked red and clean');
  }),
  'dead-spot-in-a-line': story(async (me) => {
    await me.clickAt(720, 316, { times: 2 });
    await me.wait(600);
    await me.at('double-click in the middle');
    await me.see('double click in the middle');
  }),
  'list-and-heading-out-of-line': story(async (me) => {
    await me.click(LEAD, { any: true, dx: -200 });
    await add(me, 'Heading');
    await add(me, 'Add List');
    await me.click('Second point', { any: true, times: 2, dx: -400 });
    await me.wait(500);
    await me.at('double-click on a list point');
    await me.see('out of line');
  }),
  'metric-strip': story(async (me) => {
    await me.click(LEAD, { any: true, dx: -200 });
    await add(me, 'Add Metric strip');
    await me.see('metric strip', { full: true });
  }),
  'email-in-a-slot': story(async (me) => {
    await me.click(LEAD, { any: true, dx: -200 });
    await me.click('Email');
    await me.wait(900);
    await me.see('email preview');
  }),
  'drop-a-file': story(async (me) => {
    await me.dropFile(me.files.small, 720, 600);
    await me.see('file dropped on the picture');
  }),
};
