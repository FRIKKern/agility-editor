// What readers get after a part was moved with the keys, or a heading got one Shift+Arrow: the live page, the email and
// Check page. And two more looks at a paste into a paragraph that was already there.
import { seed } from './seed.mjs';
import './text2.mjs';

const LOST = ['Four thousand green tiles', 'The old boiler burned oil', 'The worst find was', 'It sounds like a trick'];
/** Which of these words a reader can see on the page now: on top where they stand, not under something else. */
const seenBy = (me, what) => me.evaluate(`(() => { const out = {};
  for (const want of ${JSON.stringify(LOST)}) { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    out[want] = 'not there';
    for (let n = w.nextNode(); n; n = w.nextNode()) { const i = n.data.indexOf(want); if (i < 0) continue;
      if (!n.parentElement.checkVisibility() || n.parentElement.closest('.inspector, aside, .details')) continue;
      n.parentElement.scrollIntoView({ block: 'center' });
      const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + want.length);
      const b = r.getClientRects()[0]; if (!b) continue;
      const top = document.elementFromPoint(b.left + 20, b.top + b.height / 2);
      out[want] = top && (top === n.parentElement || n.parentElement.contains(top)) ? 'seen'
        : 'under ' + (top?.closest('[data-block-id],h1,h2,p,li')?.textContent ?? 'something').trim().slice(0, 40);
      break; } }
  return JSON.stringify(out); })()`).then((r) => me.log(`READER ${what}: ${r}`));
const WAY = ['What the builders found', 'Four thousand green', 'Warm water from the harbour', 'On the wall by the showers'];
/** The order a reader meets these words in, from the top of the page down. */
const downThePage = (me, what) => me.evaluate(`(() => { const at = [];
  for (const want of ${JSON.stringify(WAY)}) { const el = [...document.querySelectorAll('h1,h2,h3,p,li')].find((e) =>
    e.checkVisibility() && e.textContent.startsWith(want));
    if (el) at.push([Math.round(el.getBoundingClientRect().top + scrollY), want]); }
  return at.sort((a, b) => a[0] - b[0]).map((a) => a.join(' ')).join(' / '); })()`)
  .then((r) => me.log(`DOWN THE PAGE ${what}: ${r}`));
const after = async (me, what) => {
  await me.see(`${what} in the editor`);
  await me.click('Check page');
  await me.wait(15000);
  const said = await me.evaluate(`document.body.innerText.split('\\nProof\\n').at(-1).split('\\nHistory\\n')[0]`);
  await me.log(`CHECK ${what}: ${said.replace(/\s+/g, ' ').slice(0, 500)}`);
  await me.see(`${what} checked`);
  await me.open('/live');
  await seenBy(me, `${what} on the live page`);
  await downThePage(me, `${what} at 1440`);
  await me.see(`${what} on the live page`);
  await me.size(390);
  await me.wait(500);
  await seenBy(me, `${what} on a phone`);
  await downThePage(me, `${what} at 390`);
  await me.size(1440);
};
export const covered = (how) => async (me, { url }) => {
  await seed(url, 'article');
  await me.open('/');
  await me.wait(1200);
  await me.clickText('Warm water from the harbour');
  if (how !== 'one key') {
    for (const words of ['The old boiler', 'It sounds like a trick', 'On the wall by the showers']) {
      await me.clickText(words, { mods: 8 });
    }
    await me.key('Alt+ArrowUp', how === 'part' ? 2 : 7);
  } else await me.key('Shift+ArrowDown');
  await me.wait(600);
  await after(me, how);
};
export const pasteInOld = (source) => async (me, { url }) => {
  const list = async (what) => {
    const { section } = await (await fetch(new URL('/api/draft', url))).json();
    await me.log(`ORDER ${what}: ${section.blocks.map((b) => (b.text ?? b.heading ?? b.type).slice(0, 30)).join(' / ')}`);
  };
  await me.open('/');
  await me.wait(1000);
  await me.clickText('Start with a shape', { times: 2 });
  await me.wait(400);
  await me.key('Control+a');
  await me.type('Old words');
  await me.key('Control+a');
  await me.paste(source);
  await me.see('pasted over chosen words');
  await me.key('Escape');
  await me.wait(600);
  await list('after the paste');
  await me.click('+ Block');
  await me.click('Heading');
  await me.wait(800);
  await list('after + Block, Heading');
  await me.see('heading added');
};
