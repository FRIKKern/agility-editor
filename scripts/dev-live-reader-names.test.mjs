// /live's names, focus and paper as a reader meets them, in headless Chrome against the dev server, on a page with
// every block kind, a link whose words are its address and no title: the tab is named by the page's first words, a
// screen reader hears a readable link name, the form's Submit is a Tab stop with BarkUI's ring that is read out as
// unavailable with the reason, and on paper a link prints its address after its words unless its words are the
// address. With CI_FONT=1 on a Mac it runs with CI's wider text (CONTRIBUTING.md).
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { headingWords, isHeading } from '../src/model/reader-words.js';
import { ciFont, freePort } from '../test-support/chrome-env.mjs';
import { everyBlockPage } from '../test-support/every-block-page.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PREVIEW = 'This form is a preview and can’t be sent yet: nothing collects its answers.';
const URL_WORDS = 'https://www.example.com/trails/';
const AFTER = `[...document.querySelectorAll('main a')].map((a) => [a.textContent,
  getComputedStyle(a, '::after').content])`;

test('/live names its tab, its links and its Submit for a reader, and prints where links go', {
  timeout: 120000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  ok(port > 18000 || port < 8792, `port ${port}`);
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate } = tab;
  await ciFont(send);
  const { section, fields } = everyBlockPage();
  // No heading and no title: the tab takes the first words. Headings become paragraphs, so the layout holds.
  for (const block of section.blocks.filter(isHeading)) {
    Object.assign(block, { type: 'paragraph', text: headingWords(block) });
    delete block.heading;
  }
  delete section.title;
  section.blocks.unshift({ id: 'r-open', type: 'paragraph', text: 'Opening hours for the trail centre.' });
  section.blocks.push({ id: 'r-address', type: 'link', text: URL_WORDS, href: URL_WORDS });
  const body = JSON.stringify({ section, fields });
  equal((await fetch(new URL('/api/draft', server.url), { method: 'PUT', body })).status, 200);
  const look = async (/** @type {number} */ width, media = '', scheme = 'light') => {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setEmulatedMedia', { media, features: [{ name: 'prefers-color-scheme', value: scheme }] });
    equal((await send('Page.navigate', { url: new URL('/live', server.url).href })).errorText, undefined);
    const deadline = Date.now() + 15000;
    while (!(await evaluate(`document.readyState === 'complete' && !!document.querySelector('main [data-block]')`)
      .catch(() => false))) {
      ok(Date.now() < deadline, '/live did not load');
      await setTimeout(50);
    }
  };
  const tabKey = async () => {
    for (const type of ['keyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    }
  };

  for (const [width, scheme] of /** @type {const} */ ([[320, 'light'], [1440, 'dark']])) {
    const at = `${width} ${scheme}`;
    await look(width, '', scheme);
    equal(await evaluate('document.title'), 'Opening hours for the trail centre.', at);
    await send('Accessibility.enable');
    const { nodes } = /** @type {{ nodes: any[] }} */ (await send('Accessibility.getFullAXTree'));
    const prop = (node, name) => node.properties?.find((p) => p.name === name)?.value.value;
    const links = nodes.filter((node) => !node.ignored && node.role?.value === 'link').map((node) => node.name.value);
    ok(links.includes('example.com/trails') && !links.includes(URL_WORDS), `${at}: ${links}`);
    const submit = nodes.find((node) => node.role?.value === 'button' && node.name?.value === 'Submit');
    deepEqual([prop(submit, 'disabled'), submit?.description?.value], [true, PREVIEW], `${at}: Submit`);

    // Tab reaches the Submit, which shows BarkUI's ring and does nothing when pressed.
    await evaluate('document.activeElement?.blur()');
    let stops = 0;
    while (!(await evaluate(`document.activeElement?.dataset.slot === 'agility-form-submit'`))) {
      ok(++stops < 40, `${at}: Tab never reached Submit`);
      await tabKey();
    }
    ok((await evaluate('getComputedStyle(document.activeElement).boxShadow')).includes('0px 0px 0px 8px'),
      `${at}: the Submit shows the focus ring`);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    equal(await evaluate('location.pathname'), '/live', `${at}: pressing Submit goes nowhere`);

    // On screen no address follows a link; on paper each does, except the one whose words are its address.
    ok((await evaluate(AFTER)).every(([, content]) => content === 'none'), `${at}: the screen shows no address`);
    await look(width, 'print', scheme);
    const printed = Object.fromEntries(await evaluate(AFTER));
    deepEqual([printed['Sign up'], printed['Read more'], printed[URL_WORDS]],
      ['" (" attr(data-print) ")"', '" (" attr(data-print) ")"', 'none'], `${at}: on paper`);
    deepEqual(await evaluate(`['Sign up', 'Read more'].map((words) => [...document.querySelectorAll('main a')]
      .find((a) => a.textContent === words).dataset.print)`), ['/join', '/more'], `${at}: the addresses`);
  }
});
