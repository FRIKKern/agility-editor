// After a paste of several paragraphs: where does the next block go, and where does a paste land after a visit to
// another tab?
import './text2.mjs';

const list = async (me, url, what) => {
  const { section } = await (await fetch(new URL('/api/draft', url))).json();
  await me.log(`ORDER ${what}: ${section.blocks.map((b) => JSON.stringify(b.text ?? b.heading ?? b.label ?? b.quote
    ?? b.items ?? (b.content ? JSON.stringify(b.content).match(/"text":"([^"]*)/)?.[1] : b.type)).slice(0, 44))
    .join(' / ')}`);
};
export const paste = async (me, { url }) => {
  await me.open('/');
  await me.wait(1000);
  for (const [name, leave] of [['Escape, then + Block', true], ['straight to + Block', false]]) {
    await me.clickText('Start with a shape', { times: 2 });
    await me.wait(400);
    await me.key('Control+a');
    await me.type('One line of my own.');
    await me.key('Enter');
    await me.paste('weblong');
    await me.see(`pasted before ${name}`);
    if (leave) { await me.key('Escape'); await me.wait(500); }
    await me.click('+ Block');
    await me.click('Heading');
    await me.wait(700);
    await list(me, url, name);
    await me.see(`heading added, ${name}`);
    await me.key('Control+z', 8);
    await me.wait(800);
    await list(me, url, `${name}, undone`);
    await me.click('More');
    await me.click('Reset');
    await me.wait(1200);
    await me.open('/');
    await me.wait(1000);
  }
  for (const [name, all] of [['caret at the end', false], ['all chosen', true]]) {
    await me.clickText('Start with a shape', { times: 2 });
    await me.wait(400);
    await me.key('Control+a');
    await me.type('Before ');
    if (all) await me.key('Control+a');
    await me.paste('line');
    await me.at(`after the visit, ${name}`);
    await me.see(`pasted a line, ${name}`);
    await me.key('Escape');
    await me.wait(600);
    await list(me, url, `a line pasted with ${name}`);
    await me.click('More');
    await me.click('Reset');
    await me.wait(1200);
    await me.open('/');
    await me.wait(1000);
  }
};
