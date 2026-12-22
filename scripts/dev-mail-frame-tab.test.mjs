// Tab reaches the email in the Email preview, in headless Chrome against the dev server. The sandboxed frame is no
// Tab stop of its own, so an email without a link was skipped whole: from Open at 100% (or Dark-mode checks,
// where the email is drawn at 100 %), Tab went straight on to View HTML source. Now the region the email is drawn in is the
// stop, named for a screen reader and ringed; Tab goes on through the email's link and back to the editor, and
// Shift+Tab comes back. 390 and 1440 px, light and dark, 200 % text in dark. With AGILITY_MAIL_TAB_SHOTS set it
// saves a shot of each ringed stop there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contrast } from '../test-support/look-tab.mjs';
import { inMailFrame } from '../test-support/mail-frame.mjs';
import { ciFont } from '../test-support/chrome-env.mjs';
import { SHIFT, keyboard, openEditor, until } from '../test-support/dev-editor-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const EMAIL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=email]';
const PANEL = '#mail-preview';
const REGION = `${PANEL} [data-slot=agility-mail-content]`;
const LINK = 'https://example.test/guide';
const PAINT = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))';

// The focused stop: the control's name, or 'email' for a link in it; whether the region's ring shows, its sides
// whole and at 3:1 or more on the page around it; whether the ring's top edge is in view (on a link the browser
// may scroll the region's top away); and whether the ring is whole top to bottom in every box that clips it.
const STOP = `(() => {
  const el = document.activeElement, region = document.querySelector('${REGION}');
  const name = el.closest('[aria-label]')?.getAttribute('aria-label');
  const style = getComputedStyle(region), r = region.getBoundingClientRect(), gap = 4;
  const ring = { left: r.left - gap, right: r.right + gap, top: r.top - gap, bottom: r.bottom + gap };
  let sides = ring.left >= 0 && ring.right <= innerWidth, top = ring.top >= 0;
  let whole = top && ring.bottom <= innerHeight;
  for (let node = region.parentElement; node && node !== document.documentElement; node = node.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(node), box = node.getBoundingClientRect();
    if (overflowX !== 'visible' && (ring.left < box.left || ring.right > box.right)) sides = false;
    if (overflowY !== 'visible' && ring.top < box.top) top = false;
    if (overflowY !== 'visible' && (ring.top < box.top || ring.bottom > box.bottom)) whole = false;
  }
  // The page around the ring: the first painted ground above the region, or else the window's canvas.
  const clear = (color) => color === 'transparent' || color.endsWith(', 0)');
  let page;
  for (let node = region.parentElement; node && clear(page ?? 'transparent'); node = node.parentElement) {
    page = getComputedStyle(node).backgroundColor;
  }
  if (clear(page)) {
    const probe = region.parentElement.appendChild(document.createElement('div'));
    probe.style.background = 'Canvas';
    page = getComputedStyle(probe).backgroundColor;
    probe.remove();
  }
  return { at: el.localName === 'iframe' ? 'email' : name, top, whole, colors: [style.outlineColor, page],
    ringed: style.outlineStyle === 'solid' && style.outlineWidth === '2px' && sides };
})()`;

/** Width, scheme, whether the email has a link (and a long paragraph, so it is taller than its box at 1440 px), and
 * whether text is at 200 %. With a link, the region's ring stays whole in its box on the way in (from pull request
 * 575: one Tab on, the region stood at full height around the link, and the box cut its ring).
 * @type {[number, 'light' | 'dark', false | 'link' | 'long', boolean][]} */
const CASES = [[390, 'light', false, false], [390, 'light', 'link', true], [390, 'dark', 'link', true],
  [1440, 'light', 'long', false], [1440, 'dark', 'long', false], [1440, 'dark', false, true]];

for (const [width, scheme, link, large] of CASES) {
  test(`Tab reaches the email and comes back to the editor at ${width} px ${scheme}`
    + `${link ? `, through its link${link === 'long' ? ' in a long email' : ''}` : ''}${large ? ', 200 % text' : ''}`,
  { timeout: 90000, skip: !findChrome() }, async (t) => {
    const edit = section => {
      // The starter's # now links to the top of the message. A relative path still renders as plain text.
      section.blocks.find(({ type }) => type === 'action').href = link ? LINK : '/guide';
      if (link === 'long') section.blocks.find(({ type }) => type === 'paragraph').text = 'A tall email. '.repeat(160);
    };
    const tab = await openEditor(t, width, scheme, edit, process.env.AGILITY_MAIL_TAB_SHOTS);
    const { send, evaluate, click, ax, port, shot } = tab;
    await ciFont(send);
    if (large) await send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    await send('Page.reload');
    await tab.ready();
    await click(EMAIL);
    await until(() => evaluate(`!!document.querySelector('${PANEL} iframe')?.srcdoc
      && !document.querySelector('[data-slot=agility-surface-parity]')?.hasAttribute('aria-busy')`), 'the email');
    // The last of the preview's controls before the email: Open at 100% while the email is scaled down.
    const start = await evaluate(`(() => {
      const open = document.querySelector('${PANEL} ui-button[aria-label="Open at 100%"] button');
      const dark = document.querySelector('${PANEL} [aria-label="Dark-mode checks"] [aria-checked=true]');
      const from = open?.checkVisibility() ? open : dark;
      from.focus();
      return from.closest('[aria-label]').getAttribute('aria-label');
    })()`);
    assert.equal(start, width < 600 ? 'Open at 100%' : 'Dark-mode checks');
    const { press } = keyboard(tab);
    // The ring follows focus into and out of the sandboxed email a task later: wait up to 2 s for the stop expected.
    const stop = async (name, expected) => {
      let seen, all;
      for (const end = performance.now() + 2000; performance.now() < end;) {
        await evaluate(PAINT);
        all = await evaluate(STOP);
        all.ringed &&= contrast(all.colors[0], all.colors[1]) >= 3;
        seen = Object.fromEntries(Object.keys(expected).map((key) => [key, all[key]]));
        if (JSON.stringify(seen) === JSON.stringify(expected)) break;
      }
      t.diagnostic(`${name || expected.at}: ${JSON.stringify(all)}`);
      if (name && seen.ringed) await shot(name);
      return seen;
    };

    await press('Tab');
    const region = { at: 'Email content preview', ringed: true, whole: true }, inside = { at: 'email', ringed: true };
    assert.deepEqual(await stop('email-region', region), region, 'Tab reaches it');
    if (link) {
      // The fit used to go when a task ran before focus reached the email, and the ring came back without it. That task
      // wins on an idle page: let the page settle, Tab, and measure once settled.
      await evaluate('new Promise((done) => setTimeout(done, 400))');
      await press('Tab');
      await evaluate('new Promise((done) => setTimeout(done, 600))');
      const whole = { ...inside, whole: true };
      assert.deepEqual(await stop('email-link', whole), whole, 'Tab goes on into the email, its ring whole');
      assert.equal(await inMailFrame(port, 'document.activeElement.href'), LINK, 'the email\'s link has focus');
      await press('Tab', SHIFT);
      assert.deepEqual(await stop('', region), region, 'Shift+Tab comes back to the region, its ring whole');
    }
    // Read only after the link: once Chrome builds the accessibility tree, focus reaches the email in time and the
    // lost fit no longer shows.
    assert.deepEqual(await ax(), { role: 'region', name: 'Email content preview', description: undefined });
    if (link) {
      // The sandbox is a separate Chrome target. Key-up can finish before the link receives focus, so the
      // next Tab must wait for the link itself, even when the editor already reports the iframe as active.
      await press('Tab');
      const focused = 'document.hasFocus() && document.activeElement.href';
      await until(async () => (await inMailFrame(port, focused)) === LINK, 'focus back on the email link');
    }
    await press('Tab');
    const next = { at: 'View HTML source', ringed: false };
    assert.deepEqual(await stop('', next), next, 'Tab comes back to the editor');
    await press('Tab', SHIFT);
    const back = link ? inside : region;
    assert.deepEqual(await stop('', back), back, 'Shift+Tab goes back into the email');
  });
}
