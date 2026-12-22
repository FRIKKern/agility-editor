// Round two, first run: does the surface switch move, and what does a dropped file do?
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { realDrop } from './desktop.mjs';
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
const load = (width) => ({ on: BOTH, width, play: async (me, { site, out }) => {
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
const show = (width) => ({ on: BOTH, width, play: async (me, { site, out }) => {
  const dir = join(out, `switch-after-show-${width}.${site}`);
  const mark = () => me.evaluate(`window.__track.mark('start')`);
  await me.tab.send('Page.addScriptToEvaluateOnNewDocument', { source: TRACK });
  await me.open('/');
  await ready(me);
  for (const time of ['first', 'second']) {
    await mark();
    await me.click('Email');
    await me.wait(1500);
    await report(me, `Email pressed ${time}`, 'press', dir);
    await me.see(`email open ${time}`);
    await me.click('on the Web canvas');
    await me.wait(2500);
    await report(me, `Show in Email pressed ${time}`, 'press', dir);
    await me.see(`shown ${time}`);
    await me.click('Back to Email');
    await me.wait(1500);
    await report(me, `Back to Email pressed ${time}`, 'press', dir);
    await me.click('Web');
    await me.wait(1000);
  }
  if (site === 'main') return;
  await me.click('Check page');
  await me.wait(20000);
  await report(me, 'Check page pressed', 'press', dir);
  await me.see('checked');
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
  'switch-while-loading-1440': load(1440),
  'switch-while-loading-390': load(390),
  'switch-after-show-1440': show(1440),
  'switch-after-show-390': show(390),
};
