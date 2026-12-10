// An Action reads as the same filled button on Web (the canvas and /live) and in Email: a dark face with light words
// on a light page, a light face with dark words on a dark one, with the words at 4.5:1 or more against the face. The
// email button stays a bulletproof table cell and link, Email's dark-mode checks flip it with the reader's scheme,
// and Client support names the apps that may keep it outlined. /live's button shows BarkUI's focus ring. An Action
// with no URL is Email's error state: the preview says why and exports nothing.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mailCopyIn } from '../test-support/mail-frame.mjs';
import { contrast, lookTab, luminance, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const LABEL = 'Start reading';
const CAPTURES = process.env.AGILITY_ACTION_FILL_CAPTURES;
const STAGE = '#mail-preview [data-slot=agility-mail-stage]';
const PARAGRAPH = { id: 'p1', type: 'paragraph', text: 'A plain paragraph sits above the button.',
  wide: [1, 2, 3, 14], compact: [1, 1, 3, 9] };
const ACTION = { id: 'a1', type: 'action', text: LABEL, href: 'https://example.com/start',
  wide: [3, 2, 4, 8], compact: [3, 1, 4, 6] };
const NO_URL = { id: 'a2', type: 'action', text: 'No link yet', wide: [4, 2, 5, 8], compact: [4, 1, 5, 6] };
const FILL_FALLBACK = 'Gmail and Outlook desktop: Uses a fallback for filled buttons.';

/** A button's face and words, and the ring it shows when focused. */
const buttonRead = (selector) => `(() => {
  const button = ${query(selector)};
  if (!button) return null;
  const style = getComputedStyle(button);
  return { face: style.backgroundColor, words: style.color, text: button.textContent,
    ring: style.boxShadow, focused: document.activeElement === button && button.matches(':focus-visible') };
})()`;

/** The email's button: its cell and link faces, words, frame and the table that holds them. */
const emailRead = `(async () => {
  const doc = await ${mailCopyIn()};
  const link = doc?.querySelector('td[data-block-id="a1"] table[role=presentation] td > a[href]');
  if (!link) return null;
  const view = doc.defaultView, cell = link.parentElement, face = view.getComputedStyle(link);
  const page = view.getComputedStyle(doc.body).backgroundColor;
  const [inner, outer] = [link.getBoundingClientRect(), cell.getBoundingClientRect()];
  return { face: face.backgroundColor, cellFace: view.getComputedStyle(cell).backgroundColor, words: face.color,
    frame: view.getComputedStyle(cell).borderTopWidth, page: page === 'rgba(0, 0, 0, 0)' ? null : page,
    scheme: doc.querySelector('meta[name=color-scheme]').content, href: link.getAttribute('href'),
    text: link.textContent, fills: inner.width > 0 && inner.width <= outer.width && inner.height <= outer.height };
})()`;

test('an action is the same filled button on Web, /live and Email, light and dark, at 390 and 1280',
  { timeout: 240000, skip: !findChrome() }, async (t) => {
    const look = await lookTab(t, [PARAGRAPH, ACTION], CAPTURES);
    const { evaluate, view, open, capture, choose, pick, seed } = look;
    const items = (slot) => evaluate(`[...document.querySelectorAll(
      '#mail-preview [data-slot=agility-mail-${slot}] li')].map((item) => item.textContent)`);
    const results = [];
    for (const width of [390, 1280]) {
      for (const theme of ['light', 'dark']) {
        await view(width, theme);
        const label = `${width}-${theme}`;
        await open('/', "document.querySelector('bp-agility')?.readOnly === false", theme);
        const canvas = await evaluate(buttonRead('[data-block-id=a1] > [data-slot=agility-action]'));
        await capture(`action-canvas-${label}`, '[data-block-id=a1]');
        await choose('email');
        const email = {};
        for (const mode of ['desktop', 'mobile']) {
          await pick('Preview width', mode);
          for (const dark of ['off', 'on']) {
            await pick('Dark-mode checks', dark);
            email[`${mode}-${dark}`] = await until(() => evaluate(emailRead),
              (read) => read?.scheme === (dark === 'on' ? 'dark' : 'light'));
            await capture(`action-email-${label}-${mode}-dark-${dark}`, STAGE);
          }
        }
        await pick('Preview width', 'desktop');
        await pick('Dark-mode checks', 'off');
        const clients = await items('clients'), findings = await items('findings');
        await capture(`action-email-checks-${label}`, '#mail-preview [data-slot=agility-mail-clients]');
        await choose('tui');
        const terminal = await until(() => evaluate(`${query('#tui-preview pre')}?.textContent ?? ''`),
          (text) => text.includes(`[ ${LABEL} ]`));
        await capture(`action-terminal-${label}`, '#tui-preview pre');
        await choose('web');
        await open('/live', `!!${query('[data-block=a1]')}`, theme);
        const live = await evaluate(buttonRead('[data-block=a1]'));
        // A reader reaches the button with Tab, as a keyboard user does: that focus is :focus-visible.
        for (let step = 0; step < 10 && !(await evaluate(buttonRead('[data-block=a1]'))).focused; step++) {
          await look.key('Tab');
        }
        const focused = await evaluate(buttonRead('[data-block=a1]'));
        await capture(`action-live-focus-${label}`, '[data-block=a1]');
        results.push({ label, theme, canvas, live, focused, email, clients, findings, terminal });
      }
    }

    for (const { label, theme, canvas, live, focused, email, clients, findings } of results) {
      const { ring: _canvasRing, focused: _c, ...face } = canvas;
      deepEqual({ ...face, focused: false }, { face: live.face, words: live.words, text: LABEL, focused: false },
        `${label}: the canvas and /live draw the same button`);
      const web = contrast(live.face, live.words);
      ok(web >= 4.5, `${label}: /live's words on its face (${web.toFixed(2)}:1)`);
      ok(focused.focused && focused.ring !== 'none' && focused.ring !== live.ring,
        `${label}: /live's focus ring: ${JSON.stringify(focused)}`);
      // Web's face is darker than its words on a light page and lighter on a dark one.
      const webDark = luminance(live.face) < luminance(live.words);
      equal(webDark, theme === 'light', `${label}: Web's face`);
      for (const [mode, read] of Object.entries(email)) {
        const at = `${label} ${mode}`;
        deepEqual([read.href, read.text, read.frame, read.fills], ['https://example.com/start', LABEL, '2px', true],
          `${at}: a bulletproof button`);
        equal(read.cellFace, read.face, `${at}: the cell and the link share one face`);
        ok(read.face !== 'rgba(0, 0, 0, 0)', `${at}: filled`);
        const ratio = contrast(read.face, read.words);
        ok(ratio >= 4.5, `${at}: the words on the face (${ratio.toFixed(2)}:1)`);
        // The email follows its own scheme (Dark-mode checks), as Web follows its theme: the same filled button.
        equal(luminance(read.face) < luminance(read.words), read.scheme === 'light', `${at}: the email's face`);
      }
      ok(clients.some((line) => line === 'Apple Mail: No issues'), `${label}: ${clients}`);
      ok(findings.some((item) => item.startsWith(FILL_FALLBACK)),
        `${label}: Client support names the apps that may drop the fill: ${findings}`);
      ok(!findings.some((item) => /contrast/i.test(item)), `${label}: no contrast finding: ${findings}`);
    }

    // An Action with no URL: Email's error state says why and draws nothing; /live still shows the button.
    await seed([PARAGRAPH, ACTION, NO_URL]);
    for (const width of [390, 1280]) {
      await view(width, 'light');
      await open('/', "document.querySelector('bp-agility')?.readOnly === false", 'light');
      await capture(`action-no-url-canvas-${width}`, '[data-block-id=a2]');
      await choose('email');
      // The panel's status says the preview is unavailable; the missing URL is listed with the differences above it.
      const status = await until(() => evaluate(
        `${query('#mail-preview [data-slot=agility-mail-preview-panel] [role=status]')}?.textContent`),
      (text) => /unavailable/.test(text ?? ''));
      match(status, /^Email preview unavailable\./);
      // The differences load after the status (they compare the saved page), so wait for the row itself.
      const listed = await until(() => evaluate(
        `${query('#mail-preview [data-slot=agility-surface-differences]')}.textContent`),
      (text) => /No link yet/.test(text ?? ''));
      match(listed, /No link yet — the link has no URL yet; add one to send it in Email/,
        `${width}: the difference names the button and its missing URL`);
      await capture(`action-no-url-email-${width}`, '#mail-preview');
      await choose('web');
      await open('/live', `!!${query('[data-block=a2]')}`, 'light');
      await capture(`action-no-url-live-${width}`, '[data-block=a2]');
    }
  });
