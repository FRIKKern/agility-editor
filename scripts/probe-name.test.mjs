// LAB ONLY
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { writing } from '../test-support/rich-writing.mjs';
for (const [name, words] of [['nothing', {}], ['empty text', { text: '' }], ['null', { text: null }], ['a name', { name: 'Lead' }],
  ['empty content', { content: { blocks: [] } }]])
  test(name, { timeout: 60000 }, async (t) => {
    const p = await writing(t, 1440, 'light', words); await p.loaded();
    const see = () => p.evaluate(`document.querySelector('[data-block-id=p1]').firstElementChild.outerHTML.slice(0, 600)`);
    t.diagnostic(`STORED ${JSON.stringify(await p.block())}`);
    t.diagnostic(`CLOSED ${await see()}`);
    await p.evaluate(`document.querySelector('bp-agility').focusBlock('p1')`);
    await p.press('Enter'); await sleep(300);
    t.diagnostic(`OPEN ${await see()}`);
  });
