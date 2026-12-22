// A filled block under the author's own hands, in real Chrome: a double-click on each type leads to its words, two
// changes made while a slow save runs are both saved, and what the panel says about a filled title is what readers get.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { author, BOX, EDITOR, PAGE, PANEL } from '../test-support/field-author.mjs';
import { query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const options = { skip: !findChrome(), timeout: 180000 };
const FIELDS = [['title', 'headline', 'Headline'], ['lead', 'intro', 'Intro'], ['quote', 'saying', 'Saying'],
  ['coat', 'advice', 'Advice'], ['boats', 'link', 'Link']];
/** Where a double-click on each block puts the author: a paragraph opens in place, the others in the panel's box. */
const LANDS = { title: 'Words in Headline', lead: 'Edit Intro', quote: 'Words in Saying', coat: 'Words in Advice',
  boats: 'Link in Link' };

for (const [width, theme] of /** @type {[number, 'light' | 'dark'][]} */ ([[1440, 'light'], [390, 'dark']])) {
  test(`a double-click on a filled block of each type leads to its words, at ${width}`, options, async (t) => {
    const ui = await author(t, width, theme);
    for (const [id, name, title] of FIELDS) {
      await ui.select(id);
      await ui.create(name, title);
    }
    for (const [id] of FIELDS) {
      equal(await ui.doubleClick(id), LANDS[id], id);
      if (id !== 'lead') continue;
      await ui.send('Input.insertText', { text: ' And more.' });
      await ui.evaluate(`document.querySelector('bp-agility ui-button[aria-label="Apply paragraph"] [data-slot=button]')
        .click()`);
      await until(ui.draft, (now) => /And more/.test(now?.values?.intro ?? ''));
      await ui.saved();
    }
    // The one block no field fills still opens in place, by the canvas's own way.
    await ui.select('quote');
    await ui.push('Stop filling this block');
    await ui.saved();
    equal(await ui.doubleClick('quote'), 'Quote text');
  });
}

test('two fields changed while saves take 300 ms are both saved', options, async (t) => {
  const ui = await author(t, 1440, 'light');
  for (const [id, name, title] of FIELDS.slice(0, 3)) {
    await ui.select(id);
    await ui.create(name, title);
  }
  await ui.evaluate(`(() => { const send = window.fetch; window.puts = 0;
    window.fetch = async (url, init) => {
      if (init?.method !== 'PUT') return send(url, init);
      window.puts += 1;
      const answer = await send(url, init);
      await new Promise((done) => setTimeout(done, 300));
      return answer;
    }; return true; })()`);
  // Three boxes written one after the other, each left for the next at once: the first save is under way by then.
  const wrote = { title: 'Written first', lead: 'Written second', quote: 'Written third' };
  const busy = [];
  for (const [id, words] of Object.entries(wrote)) {
    busy.push(await ui.evaluate(`(() => { const editor = ${EDITOR}; editor.select(['${id}']);
      const box = ${query(BOX)}; box.focus();
      if (box.readOnly) return 'locked';
      box.select(); return editor.readOnly; })()`));
    await ui.send('Input.insertText', { text: words });
    await ui.evaluate(`(${query(BOX)}.blur(), true)`);
  }
  deepEqual(busy, [false, true, true], 'the second and third are written during a save');
  const { values } = await until(ui.draft, (now) => now?.values?.saying === wrote.quote);
  deepEqual([values.headline, values.intro, values.saying], Object.values(wrote));
  await ui.saved();
  equal(await ui.evaluate(`!dispatchEvent(new Event('beforeunload', { cancelable: true }))`), false, 'nothing is left');
  for (const id of Object.keys(wrote)) {
    const shown = await ui.evaluate(`document.querySelector('[data-block-id=${id}]').textContent`);
    ok(shown.includes(wrote[id]), shown);
  }
});

test('the link target suggested for a filled title is one the live page has, and a link lands on it', options,
  async (t) => {
    const ui = await author(t, 1440, 'light');
    await ui.select('title');
    await ui.create('headline', 'Headline');
    await ui.type(BOX, 'Morning at the pier');
    await ui.press('Enter');
    await until(ui.draft, (now) => now?.values?.headline === 'Morning at the pier');
    await ui.saved();
    const INSPECTOR = '[data-slot=agility-block-inspector]';
    const USE = `${INSPECTOR} ui-button[aria-label^="Use #"] [data-slot=button]`;
    const APPLY = `${INSPECTOR} ui-button[aria-label=Apply] [data-slot=button]`;
    equal(await ui.evaluate(`${query(USE)}.textContent`), 'Use #morning-at-the-pier', 'by the words on the page');
    await ui.into(USE);
    await ui.click(USE);
    await ui.into(APPLY);
    await ui.click(APPLY);
    await until(ui.draft, (now) => now?.section.blocks[0].anchor === 'morning-at-the-pier');
    await ui.saved();
    const undo = await ui.evaluate(`${EDITOR}.querySelector('ui-button[aria-label=Undo] [data-slot=button]').title`);
    match(undo, /link target of Heading “Morning at the pier”/);
    // The button's own list names the title as the page shows it; its choice is the address the live page has.
    await ui.select('boats');
    deepEqual(await ui.evaluate(`document.querySelector('${INSPECTOR} ui-select[aria-label="Link to a heading"]')
      .items.map(({ value, label }) => [value, label])`),
    [['morning-at-the-pier', 'Morning at the pier (#morning-at-the-pier)']]);
    await ui.type(`${INSPECTOR} textarea[name=href]`, '#morning-at-the-pier');
    await ui.press('Enter');
    await until(ui.draft, (now) => now?.section.blocks[4].href === '#morning-at-the-pier');
    await ui.saved();
    match(await ui.live(), /<h1[^>]* id="morning-at-the-pier"[^>]*>Morning at the pier<\/h1>/);
    await ui.open('/live', 'true', 'light');
    await ui.evaluate(`document.querySelector('a[href="#morning-at-the-pier"]').click()`);
    equal(await ui.evaluate(`[location.hash, document.querySelector(':target')?.textContent].join(' ')`),
      '#morning-at-the-pier Morning at the pier');
  });

test('a blocked check names a filled block by the words on the page', options, async (t) => {
  const under = PAGE.map((block) => (block.id === 'quote' ? { ...block, compact: PAGE[1].compact } : block));
  const ui = await author(t, 1440, 'light', under);
  await ui.select('lead');
  await ui.create('intro', 'Intro');
  await ui.type(BOX, 'Quite other words by now.');
  await ui.push('Save words');
  await until(ui.draft, (now) => now?.values?.intro === 'Quite other words by now.');
  equal((await ui.check()).state, 'Blocked');
  const rows = await ui.evaluate(`${query('#proof-issues')}.textContent`);
  match(rows, /Quite other words by now/);
  ok(!rows.includes('The first boats leave at six'), rows);
  equal(await ui.evaluate(`${query(PANEL)}.textContent.includes('The first boats leave at six')`), false);
});

test('an answer to the panel’s question leaves focus on what it was about', options, async (t) => {
  const ui = await author(t, 1440, 'light');
  for (const [id, name, title] of FIELDS.slice(0, 2)) {
    await ui.select(id);
    await ui.create(name, title);
  }
  await ui.select('quote');
  const focused = () => ui.evaluate(`[document.activeElement.dataset.slot,
    document.activeElement.closest('ui-button')?.getAttribute('aria-label') ?? ''].join(' ').trim()`);
  // From no field, and from one field to another.
  for (const field of ['headline', 'intro']) {
    for (const [answer, lands] of [['Cancel', 'button Fill this block'],
      ['Keep existing value', 'agility-current-binding']]) {
      await ui.evaluate(`(() => { const select = ${query(`${PANEL} ui-select[aria-label="Document field"]`)};
        select.value = '${field}'; select.dispatchEvent(new Event('valuechange')); return true; })()`);
      await ui.push('Fill this block');
      equal(await focused(), 'agility-field-question', 'the question takes focus, and is read first');
      await ui.press('Tab');
      equal(await focused(), 'button Keep existing value', 'its first answer is the next stop');
      await ui.push(answer);
      equal(await focused(), lands, `${field}: ${answer}`);
      await ui.saved();
    }
  }
});
