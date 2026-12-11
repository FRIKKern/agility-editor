// Images without alt text and mail or phone Actions, on every reader surface, in headless Chrome against the dev
// server at 390 and 1280 px, light and dark. Set AGILITY_ALT_MAILTO_CAPTURES to a folder to save what each shows.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { LINK_HINT } from '../src/chrome/block-inspector-markup.js';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { mailCopyIn, pointerClick } from '../test-support/mail-frame.mjs';
import { afterPaint } from '../test-support/tui-frame.mjs';
import { prove } from './dev.mjs';
import { findChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_ALT_MAILTO_CAPTURES;
const EMAIL = '#mail-preview';
const DIFFERENCES = EMAIL + ' [data-slot=agility-surface-differences]';
const TERMINAL = '#tui-preview';
const MAIL = 'mailto:crew@example.test?subject=Trail%20day';
const CALL = 'tel:+47-123-45-678';
const NO_ALT = 'The ridge at dusk — Image “The ridge at dusk” has no alt text, so it is left out of the email. '
  + 'Add alt text to send it.';
const TRAP = 'Action “Open sesame” has an invalid URL. Readers won’t see it.';

// Full web addresses: an image at a site path is a difference of its own in Email.
const WEB_IMAGE = 'https://example.test/favicon.svg';
const blocks = [
  { id: 'title', type: 'heading', level: 1, heading: 'Trail day' },
  { id: 'intro', type: 'paragraph', text: 'Meet at the ridge car park at nine.' },
  { id: 'with-alt', type: 'figure', src: WEB_IMAGE, alt: 'A trail map', caption: 'The loop' },
  { id: 'no-alt', type: 'figure', src: WEB_IMAGE, caption: 'The ridge at dusk' },
  { id: 'flourish', type: 'image', src: WEB_IMAGE, alt: '', decorative: true },
  { id: 'mail', type: 'action', label: 'Email the crew', href: MAIL },
  { id: 'call', type: 'action', label: 'Call the hut', href: CALL },
  { id: 'trap', type: 'action', label: 'Open sesame', href: 'javascript:alert(1)' },
].map((block, row) => ({ ...block, wide: [2 * row + 1, 2, 2 * row + 3, 14],
  compact: [2 * row + 1, 1, 2 * row + 3, 9] }));

const emailRead = `(async () => {
  const doc = await ${mailCopyIn()};
  if (!doc) return null;
  const cell = (id) => doc.querySelector('[data-block-id="' + id + '"]');
  const alt = (id) => cell(id)?.querySelector('img')?.getAttribute('alt') ?? null;
  const read = { scheme: doc.querySelector('meta[name=color-scheme]').content, width: doc.defaultView.innerWidth,
    images: [alt('with-alt'), alt('no-alt'), cell('no-alt')?.textContent, alt('flourish')],
    actions: ['mail', 'call', 'trap'].map((id) => cell(id)?.querySelector('a')?.getAttribute('href') ?? null) };
  doc.defaultView.frameElement.remove();
  return read;
})()`;

test('Email sends an image without alt text as its caption, and mail and phone Actions reach every surface',
  { timeout: 300000, skip: !findChrome() }, async (t) => {
    const look = await lookTab(t, blocks, CAPTURES, { prove });
    const { evaluate, send, open, view, capture, choose, pick, key } = look;
    const page = async (name) => {
      if (!CAPTURES) return;
      await evaluate(afterPaint);
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(data, 'base64'));
    };
    const editor = () => open('/', `${query('bp-agility')}?.readOnly === false
      && !${query('[data-slot=agility-surface-parity]')}?.hasAttribute('aria-busy')`, theme);
    let theme = 'light';
    for (const viewport of [390, 1280]) {
      for (theme of ['light', 'dark']) {
        const at = `${viewport}-${theme}`;
        await view(viewport, theme);
        await editor();
        const action = (id) => `bp-agility [data-block-id=${id}]`;
        deepEqual(await evaluate(`['mail', 'call', 'trap'].map((id) => {
          const node = document.querySelector('bp-agility [data-block-id=' + id + ']');
          return [node.querySelector('[data-slot=agility-action]')?.getAttribute('href') ?? null,
            node.querySelector('small')?.textContent ?? null];
        })`), [[MAIL, null], [CALL, null], [null, 'Invalid URL']], at);
        await evaluate(`${query(action('mail'))}.scrollIntoView({ block: 'center' })`);
        await page(`canvas-${at}`);

        await evaluate(`${query('#check [data-slot=button]')}.scrollIntoView({ block: 'center' })`);
        await pointerClick(look, '#check [data-slot=button]');
        // Web's own missing alt text blocks the Proof; the reader notes still name each Action.
        equal(await until(() => evaluate(`${query('#proof-state')}.textContent`),
          (state) => !/^(Unchecked|Checking)/.test(state)), 'Blocked', at);
        const proof = await evaluate(`${query('#proof-status')}.innerText`);
        ok(proof.includes(TRAP), at);
        ok(!/Email the crew|Call the hut/.test(proof), `${at}: the Proof does not call mail or phone links invalid`);
        await evaluate(`${query('#proof-state')}.scrollIntoView({ block: 'start' })`);
        await page(`proof-${at}`);

        await choose('email');
        const status = () => evaluate(`${query('#surface-parity-email')}?.textContent`);
        equal(await until(status, (words) => /difference/.test(words)), '2 differences in Email', at);
        for (const mode of ['desktop', 'mobile']) {
          await pick('Preview width', mode);
          for (const dark of ['off', 'on']) {
            await pick('Dark-mode checks', dark);
            const shot = `${at}-${mode}-checks-${dark}`;
            const scheme = dark === 'on' ? 'dark' : 'light', width = mode === 'mobile' ? 375 : 600;
            const mail = await until(() => evaluate(emailRead), (value) =>
              value?.scheme === scheme && value.width === width);
            deepEqual(mail.images, ['A trail map', null, 'The ridge at dusk', ''], shot);
            deepEqual(mail.actions, [MAIL, CALL, null], shot);
            equal(await evaluate('document.documentElement.scrollWidth'), viewport, shot);
            await evaluate(`${query(EMAIL)}.scrollIntoView({ block: 'start' })`);
            await page(`email-${shot}`);
          }
        }

        const rows = await evaluate(`[...document.querySelectorAll(${JSON.stringify(DIFFERENCES + ' li > span')})]
          .map(({ textContent }) => textContent)`);
        ok(rows.includes('Open sesame — Invalid URL. Readers won’t see it.'), at);
        equal(rows.filter((row) => row === NO_ALT).length, 1, `${at}: the image is listed once`);
        const show = `${DIFFERENCES} li:nth-child(${rows.indexOf(NO_ALT) + 1}) [data-slot=button]`;
        await evaluate(`${query(EMAIL + '-heading')}.focus()`);
        const focused = `document.activeElement === ${query(show)}`;
        for (let step = 0; step < 16 && !(await evaluate(focused)); step++) await key('Tab');
        ok(await evaluate(`${focused} && ${query(show)}.matches(':focus-visible')`), at);
        await capture(`differences-${at}`, DIFFERENCES);
        await key('Enter');
        const selected = '[data-slot=agility-block][aria-selected=true]';
        deepEqual(await evaluate(`[${query(selected)}?.dataset.blockId,
          document.activeElement.getAttribute('aria-label')]`), ['no-alt', 'Alt text'], at);
        await page(`show-no-alt-${at}`);

        await choose('tui');
        const pre = query(TERMINAL + ' pre');
        const text = await until(() => evaluate(`${pre}?.checkVisibility() && ${pre}.innerText`),
          (value) => typeof value === 'string' && value.includes('Meet at the ridge'));
        for (const words of ['[ Email the crew ]', '[ Call the hut ]', 'mailto:crew@example', 'tel:+47-123-45-678'])
          ok(text.includes(words), `${at}: Terminal shows ${words}`);
        ok(!/Open sesame|javascript/.test(text), at);
        await evaluate(`${pre}.scrollIntoView({ block: 'center' })`);
        await page(`terminal-${at}`);

        await open('/live', '!!document.querySelector("main[data-live]")', theme);
        deepEqual(await evaluate(`[...document.querySelectorAll('[data-slot=agility-action]')]
          .map((node) => [node.textContent, node.getAttribute('href')])`),
        [['Email the crew', MAIL], ['Call the hut', CALL]], at);
        deepEqual(await evaluate(`[...document.querySelectorAll('main img')].map((img) => img.getAttribute('alt'))`),
          ['A trail map', '', ''], at);
        await evaluate(`${query('[data-slot=agility-action]')}.scrollIntoView({ block: 'center' })`);
        await page(`live-${at}`);
      }
    }
    // The inspector lists the link forms Email turns into buttons.
    await editor();
    await evaluate(`${query('bp-agility [data-block-id=mail]')}.focus()`);
    await key('Enter');
    const hint = '[data-slot=agility-block-inspector] [data-block-type=action] ui-textarea + ui-field-description';
    equal(await until(() => evaluate(`${query(hint)}?.checkVisibility()
      && ${query(hint)}.textContent.replace(/\\s+/g, ' ').trim()`), Boolean), LINK_HINT);
    await capture('action-inspector-hint', '[data-slot=agility-block-inspector]');
  });
