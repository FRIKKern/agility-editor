// A slow server: every answer after 300 ms, and a save that fails. What is seen, and is anything lost?
import { lap, METER } from './meter.mjs';
import { inject, seed, slowly, words } from './seed.mjs';

const ROWS = ['The kitchen is closed on Mondays.', 'On Tuesdays we bake bread.', 'On Wednesdays we eat it.',
  'Nobody remembers what we do on Thursdays.'];
const kept = async (me, url, when) => {
  const all = await words(url);
  const page = await me.evaluate('document.querySelector("bp-agility").innerText');
  await me.log(`KEPT ${when}: ${ROWS.map((row, i) => `row ${i + 1} stored ${all.includes(row)} shown ${
    page.includes(row)}`).join('; ')}`);
};
export const slow = (how, place = 'Start with a shape', times = 1) => async (me, { url }) => {
  if (place !== 'Start with a shape') await seed(url, 'article');
  await inject(me, METER);
  await me.open('/');
  await me.wait(1500);
  await me.tab.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/draft', requestStage: 'Request' }] });
  await slowly(me, 300);
  await me.clickText(place, { times: 2 });
  await me.wait(400);
  await me.key('Control+a');
  await me.type(ROWS[0], 40);
  await me.key('Enter');
  await me.type(ROWS[1], 40);
  await me.see('typed while it saves');
  await lap(me, 'slow writing');
  me.tab.state.fail.push(...Array(times).fill(how));
  await me.key('Enter');
  await me.type(ROWS[2], 40);
  await me.see('typed on after the failed save');
  await me.log(`the message about it stands at ${JSON.stringify(await me.evaluate(
    '(({ top, height }) => [top, height])(document.getElementById("draft-error").getBoundingClientRect())'))}: ${
    await me.evaluate('document.getElementById("draft-error").textContent')}`);
  await me.wait(1500);
  await kept(me, url, 'after the failed save');
  await me.key('Enter');
  await me.type(ROWS[3], 40);
  await me.key('Escape');
  await me.wait(1500);
  await me.see('one more paragraph and Escape');
  await kept(me, url, 'one more paragraph and Escape');
  if (await me.where('Retry')) await me.click('Retry');
  await me.wait(1500);
  await me.see('after Retry, or without it');
  await kept(me, url, 'after Retry');
  // Again, and then the author closes the page without having seen it.
  me.tab.state.fail.push(how);
  await me.clickText('On Tuesdays', { times: 2 });
  await me.key('End');
  await me.type(' Rye, mostly.', 40);
  await me.key('Escape');
  await me.wait(1200);
  await me.see('second failed save');
  me.tab.state.leave = false;
  await me.reload();
  await me.see('reload answered with Cancel');
  await me.log(`stored: ${(await words(url)).includes('Rye')}`);
  me.tab.state.leave = true;
  await lap(me, 'slow visit');
};
