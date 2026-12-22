// LAB ONLY: a block is chosen while one save after another is on its way. The answer comes between opening the list and choosing.
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { EDITOR } from '../test-support/dev-editor-tab.mjs';
import { writing } from '../test-support/rich-writing.mjs';

for (const at of ['before the list opens', 'while the list is open', 'after the choice'])
  test(`the first answer comes ${at}`, { timeout: 60000 }, async (t) => {
    const p = await writing(t, 1440, 'light', 'Before you go.');
    if (!process.env.PLAIN) await p.loaded();
    await p.holdSaves();
    for (const words of [' One.', ' Two.']) {
      await p.open(3); await p.press('End'); await p.type(words); await p.press('Escape'); await sleep(100);
    }
    await p.held();
    if (at === 'before the list opens') { await p.answer(); await p.held(); }
    await p.openBlocks();
    if (at === 'while the list is open') { await p.answer(); await p.held(); }
    await p.pickHeading();
    t.diagnostic(`AFTER THE CHOICE ${await p.blocksSay()}`);
    await p.answerAll();
    await sleep(2000);
    t.diagnostic(`IN THE END ${await p.blocksSay()} | ${await p.evaluate(`JSON.stringify(${EDITOR}.section.blocks.map((b) => b.heading ?? b.text ?? b.type))`)}`);
  });
