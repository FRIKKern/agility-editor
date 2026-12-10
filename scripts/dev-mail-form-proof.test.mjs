// Set AGILITY_FORM_PROOF_CAPTURES to save the focused Proof and Email, and the Terminal form.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { inMailFrame, mailBodyIn, pointerClick } from '../test-support/mail-frame.mjs';
import { afterPaint } from '../test-support/tui-frame.mjs';
import { prove } from './dev.mjs';
import { findChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_FORM_PROOF_CAPTURES;
const EMAIL = '#mail-preview';
const TUI = '#tui-preview';
const PROOF = '#proof-issues';
const SHOW = PROOF + ' [data-slot=button]';
const ALT = '.inspector input[name=alt]';
const BACK = '[data-slot=agility-difference-return] [data-slot=button]';
const STAGE = EMAIL + ' [data-slot=agility-mail-stage]';
const DIFFERENCES = '[data-slot=agility-surface-differences]';
const PAGE = 'https://example.test/rsvp';
const PROMPT = 'Open the page to fill in this form.';
const IMAGE_ISSUE = 'Image “The ridge at dusk” has no alt text. Screen readers have nothing to say for it.';

const blocks = [
  { id: 'title', type: 'heading', level: 1, heading: 'Trail day' },
  { id: 'ridge', type: 'figure', src: '/favicon.svg', caption: 'The ridge at dusk' },
  { id: 'rsvp', type: 'form', kind: 'questionnaire', title: 'Trail day RSVP', intro: 'Tell us if you can come.',
    submit: { href: PAGE }, questions: [{ id: 'who', type: 'text', prompt: 'Your name' }] },
  { id: 'draft-form', type: 'form', kind: 'questionnaire', title: 'Form title', intro: 'Add form instructions.' },
].map((block, index) => ({ ...block, wide: [index + 1, 1, index + 2, 16], compact: [index + 1, 1, index + 2, 9] }));

test('the form has an Email link and a Terminal difference, and the Proof focuses Alt text',
  { timeout: 180000, skip: !findChrome() }, async (t) => {
    let port;
    const look = await lookTab(t, blocks, CAPTURES, {
      prove(origin, draft, frames, chromePort) {
        port = chromePort;
        return prove(origin, draft, frames, port);
      },
    });
    const { choose, evaluate, key, open, pick, send, view } = look;
    const capture = async (name, selector) => {
      if (!CAPTURES) return;
      await evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
      await evaluate(afterPaint);
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(data, 'base64'));
    };
    const tabTo = async (focused, limit) => {
      for (let step = 0; step < limit; step++) {
        if (await focused()) return;
        await key('Tab');
      }
      ok(await focused(), 'Tab reaches the requested control with visible focus');
    };
    const words = (selector) => evaluate(`${query(selector)}?.innerText`);

    for (const width of [390, 1280]) {
      for (const theme of ['light', 'dark']) {
        const at = `${width}-${theme}`;
        await view(width, theme);
        await open('/', `${query('bp-agility')}?.readOnly === false
          && ${query('#surface-parity-email')}?.textContent.includes('difference')`, theme);

        const check = '#check [data-slot=button]';
        await evaluate(`${query(check)}.scrollIntoView({ block: 'center' })`);
        await pointerClick(look, check);
        await until(() => words('#proof-state'), (text) => text === 'Blocked');
        match(await words(PROOF) ?? '', /Image “The ridge at dusk” has no alt text\./, at);
        equal(await evaluate(`${query(PROOF + ' li')}.firstChild.textContent`), IMAGE_ISSUE, at);
        ok(!(await words('#proof-findings')).includes('missing-alt (1)'), at);
        await evaluate(`${query('#proof-status')}.focus()`);
        const showFocused = () => evaluate(`document.activeElement === ${query(SHOW)}
          && ${query(SHOW)}.matches(':focus-visible')`);
        await tabTo(showFocused, 4);
        await capture(`proof-${at}`, '[aria-labelledby=proof-label]');
        await key('Enter');
        equal(await evaluate(`document.activeElement === ${query(ALT)} && ${query(ALT)}.matches(':focus-visible')`),
          true, at);
        equal(await words(BACK), 'Back to Proof', at);
        equal(await evaluate("document.querySelector('bp-agility').selected[0]"), 'ridge', at);
        await capture(`proof-alt-field-${at}`, ALT);
        await evaluate(`${query(BACK)}.focus()`);
        await key('Enter');
        ok(await showFocused(), at);
        equal(await evaluate(`Boolean(${query(BACK)})`), false, at);

        await choose('email');
        if (width === 390) await pick('Preview width', 'mobile');
        if (theme === 'dark') await pick('Dark-mode checks', 'on');
        const mail = await until(() => evaluate(`(() => {
          const body = ${mailBodyIn()};
          const row = (id) => body.querySelector('[data-block-id=' + id + ']');
          const link = row('rsvp')?.querySelector('a');
          return row('draft-form') && [link?.textContent, link?.getAttribute('href'),
            row('draft-form').querySelector('a')?.href, row('draft-form').lastChild.textContent];
        })()`), Boolean);
        deepEqual(mail, [PROMPT, PAGE, null, PROMPT], at);
        match(await words(`${EMAIL} ${DIFFERENCES}`), /The form is left out of the email\. Readers need to open/, at);
        await evaluate(`${query(EMAIL + '-heading')}.focus()`);
        await tabTo(() => inMailFrame(port,
          "document.activeElement.matches('a:focus-visible')").catch(() => false), 32);
        equal(await inMailFrame(port, 'document.activeElement.textContent'), PROMPT, at);
        await capture(`email-link-${at}`, STAGE);
        equal(await inMailFrame(port, "document.activeElement.matches('a:focus-visible')"), true, at);

        await choose('tui');
        const text = await until(() => words(TUI + ' pre'), (frame) => frame?.includes('Your name: [ — ]'));
        ok(text.includes(PROMPT), at);
        ok(!text.slice(text.indexOf('Form title')).includes('[ Submit ]'), at);
        const differences = await words(`${TUI} ${DIFFERENCES}`);
        for (const title of ['Trail day RSVP', 'Form title']) {
          ok(differences.includes(`${title} — The form is shown as text. Open the page to fill it in.`), at);
        }
        await capture(`terminal-${at}`, TUI + ' pre');
        equal(await evaluate('document.documentElement.scrollWidth'), width, at);
      }
    }
  });
