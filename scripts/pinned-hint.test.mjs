// @ts-nocheck
// Lab only: where main puts the writing hint over a tall open text.
import { test } from 'node:test';
import { longArticle } from '../test-support/long-article.mjs';
import { EDITOR, NOTE, writer } from '../test-support/pinned-tools.mjs';

for (const look of [[390, 'compact', 'light', 32], [390, 'compact', 'light', 16], [1440, 'wide', 'light', 16]]) {
  test(`hint ${look[0]} ${look[3]}`, { timeout: 60000 }, async (t) => {
    const section = longArticle(), long = section.blocks.find((b) => b.id === 'p5-3');
    long.text = `${long.text} `.repeat(10).trim();
    const me = await writer(t, look, section);
    await me.evaluate(`${EDITOR}.focusBlock('p5-3')`);
    await me.settle();
    await me.press('Enter');
    await me.wait("!!document.querySelector('[data-slot=agility-key-note]').textContent");
    await me.settle();
    const { over, end } = await me.see();
    const open = await me.evaluate(`document.querySelector('[data-slot=agility-text]').getBoundingClientRect().top`);
    console.log(`HINT ${look[0]} ${look[3]} ${JSON.stringify(await me.evaluate(NOTE))} text from ${open}, ${over} to ${end}`);
    await me.shot(`hint-${look[3]}`);
  });
}
