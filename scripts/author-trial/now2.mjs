// Round two, first run: does the surface switch move, and what does a dropped file do?
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { realDrop } from './desktop.mjs';
import { seed } from './seed.mjs';
import { moves, READ, TRACK } from './track.mjs';

const BOTH = ['958', 'main'];
const report = async (me, what, from, dir) => {
  const seen = JSON.parse(await me.evaluate(READ));
  const { steps, words } = moves(seen, from);
  await me.log(`MOVE ${what}: ${words}`);
  for (const step of steps.length > 24 ? [...steps.slice(0, 12), '...', ...steps.slice(-12)] : steps) {
    await me.log(`    ${step}`);
  }
  await me.log(`  paint ${JSON.stringify(seen.paint)}, ${seen.frames} frames in ${seen.now} ms, shifts `
    + JSON.stringify(seen.shifts.slice(-8)));
  await writeFile(join(dir, `${what.replace(/\W+/g, '-')}.json`), JSON.stringify(seen));
};
const slow = async (me, on) => {
  await me.tab.send('Network.emulateNetworkConditions', { offline: false, latency: on ? 300 : 0,
    downloadThroughput: -1, uploadThroughput: -1 });
  await me.tab.send('Emulation.setCPUThrottlingRate', { rate: on ? 4 : 1 });
};
const ready = async (me) => {
  for (let i = 0; i < 60; i++) {
    if (await me.evaluate(`!!document.querySelector('[data-block-id]')`)) break;
    await me.wait(500);
  }
  await me.wait(2500);
};
export const load = (width) => ({ on: BOTH, width, play: async (me, { site, out }) => {
  const dir = join(out, `switch-while-loading-${width}.${site}`);
  await me.tab.send('Page.addScriptToEvaluateOnNewDocument', { source: TRACK });
  for (const [speed, on] of [['fast', false], ['fast again', false], ['slow', true], ['slow again', true]]) {
    await slow(me, on);
    await me.open('/');
    await ready(me);
    await report(me, `loading ${speed}`, '', dir);
  }
  await slow(me, false);
  await me.see('loaded');
} });
export const show = (width, article) => ({ on: BOTH, width, play: async (me, { site, url, out }) => {
  if (article) await seed(url, 'article');
  const dir = join(out, `switch-after-show-${width}${article ? '-long' : ''}.${site}`);
  await me.tab.send('Page.addScriptToEvaluateOnNewDocument', { source: TRACK });
  await me.open('/');
  await ready(me);
  for (const [time, nth] of [['first', 0], ['second', -1]]) {
    await me.click('Email');
    await me.wait(1500);
    await report(me, `Email pressed ${time}`, 'press', dir);
    await me.see(`email open ${time}`);
    await me.click('on the Web canvas', { nth, free: true });
    await me.wait(2500);
    await report(me, `Show in Email pressed ${time}`, 'press', dir);
    await me.see(`shown ${time}`);
    await me.click('Back to Email');
    await me.wait(1500);
    await report(me, `Back to Email pressed ${time}`, 'press', dir);
    await me.see(`back ${time}`);
    await me.click('Web');
    await me.wait(1000);
  }
  if (site === 'main') return;
  await me.click('Check page');
  await me.wait(article ? 25000 : 18000);
  await report(me, 'Check page pressed', 'press', dir);
  await me.see('checked');
  if (await me.click('Show ', { role: 'button', free: true })) {
    await me.wait(2000);
    await report(me, 'Show in the Proof pressed', 'press', dir);
    await me.see('shown from the Proof');
  }
} });

const CASES = { 'on the picture': [720, 600], 'beside the picture': [110, 600], 'on the text': [560, 316],
  'on the header': [40, 30] };
const settle = async (me, said, before) => {
  await me.wait(1500);
  const tabs = await me.tabs();
  await me.log(`DROP ${said}: tabs before ${JSON.stringify(before)} after ${JSON.stringify(tabs)}`);
};

export const stories = {
  'drop-by-devtools': { on: BOTH, play: async (me) => {
    for (const [said, [x, y]] of Object.entries(CASES)) for (const time of [1, 2]) {
      await me.open('/');
      await me.wait(800);
      const before = await me.tabs();
      await me.dropFile(me.files.small, x, y);
      await settle(me, `${said} (${time})`, before);
      if (time === 1) await me.see(`dropped ${said}`);
    }
    await me.open('/');
    await me.clickAt(480, 316, { times: 2 });
    await me.type('Half a sentence');
    const before = await me.tabs();
    await me.dropFile(me.files.small, 480, 316);
    await settle(me, 'in the open text', before);
    await me.see('dropped in the open text');
    await me.open('/live');
    const plain = await me.tabs();
    await me.dropFile(me.files.small, 720, 600);
    await settle(me, 'CONTROL: on the live page', plain);
    await me.see('dropped on the live page');
  } },
  'drop-by-mouse': { on: BOTH, play: async (me, { url, out, site }) => {
    await realDrop({ url, dir: join(out, `drop-by-mouse.${site}`), file: me.files.small, log: me.log, cases: CASES,
      twice: site === '958' });
  } },
};
