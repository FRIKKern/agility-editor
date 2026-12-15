import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { keyboard } from './dev-editor-tab.mjs';
import { INSPECTOR, PANEL, PICKER, dead, inDialogFrame, openProduct, q } from './heading-anchor-page.mjs';
import { mailBodyIn, openFullSizeEmail } from './mail-frame.mjs';
import { findChrome } from '../scripts/lib/chrome.mjs';

const ANCHOR = `${INSPECTOR} input[name=anchor]`;
const USE = `${INSPECTOR} ui-button[aria-label^="Use #"]`;
const APPLY = `${INSPECTOR} ui-button[aria-label=Apply] [data-slot=button]`;
const ERROR = `${INSPECTOR} [data-block-type=heading] ui-field[invalid] ui-field-error`;
const HREF = `${INSPECTOR} textarea[name=href]`;
const TAKEN = 'Heading “Specifications” already uses #specifications. Pick another link target.';
const block = (/** @type {any} */ section, /** @type {string} */ id) => section.blocks.find((b) => b.id === id);

const TITLE = 'a heading takes a link target an Action picks by keyboard, and the link lands on /live and in Email';

/**
 * One look of "a heading takes a link target": each look checks the page, follows the link on /live and in the
 * full-size Email, so each is its own test file (scripts/dev-heading-anchor-<width>-<scheme>.test.mjs) and node --test
 * can run and shard them apart.
 * @param {number} width @param {'light' | 'dark'} scheme
 */
export function anchorLook(width, scheme) {
  test(`${TITLE}, ${width} ${scheme}`, {
    timeout: 300000, skip: !findChrome(),
  }, async (st) => {
    const page = await openProduct(st, width, scheme);
    const { evaluate, send, press, select, check, waitFor, saved, shot, surface, differences, fits } = page;
    const { press: key } = keyboard(page);

    // The scout's link names the heading's block id, which no surface draws as a target.
    ok((await check()).includes(`Action ${dead('#p-specs')}`), 'Check names the dead link');
    await evaluate(`${q('#proof-surfaces')}.scrollIntoView({ block: 'center' })`);
    await shot('1-check-dead-link');

    await select('p-specs');
    await waitFor(`${q(`${USE} [data-slot=button]`)}?.checkVisibility()`);
    equal(await evaluate(`${q(USE)}.textContent`), 'Use #specifications');
    await evaluate(`${q(ANCHOR)}.scrollIntoView({ block: 'center' })`);
    await shot('2-heading-suggestion');
    await press(`${USE} [data-slot=button]`);
    equal(await evaluate(`${q(ANCHOR)}.value`), 'specifications');
    await press(APPLY);
    await saved((section) => block(section, 'p-specs').anchor === 'specifications', 'the link target');

    // A second heading cannot take the same name.
    await select('p-title');
    await evaluate(`${q(ANCHOR)}.focus()`);
    await send('Input.insertText', { text: 'specifications' });
    // Like Link URL, the error waits while the author types, and shows on Enter.
    ok(!(await evaluate(`!!${q(ERROR)}?.checkVisibility()`)), 'no error while typing');
    await key('Enter');
    await waitFor(`${q(ERROR)}?.checkVisibility()`);
    deepEqual(await evaluate(`[${q(ERROR)}.textContent, ${q(APPLY)}.hasAttribute('data-disabled'),
      ${q(`${INSPECTOR} [data-slot=agility-block-errors]`)}.textContent]`),
    [TAKEN, true, 'Fix the marked field before applying.']);
    await evaluate(`${q(ANCHOR)}.scrollIntoView({ block: 'center' })`);
    await shot('3-duplicate-error');
    await evaluate(`Object.assign(${q(ANCHOR)}, { value: '' }).dispatchEvent(new Event('input', { bubbles: true }))`);
    await waitFor(`!${q(ERROR)}`);

    // The Action picks the heading from a list, by keyboard.
    await select('p-see');
    await evaluate(`${q(HREF)}.focus()`);
    await key('Tab');
    ok(await evaluate(`document.activeElement === ${q(PICKER)} && ${q(PICKER)}.matches(':focus-visible')`),
      'Tab from Link URL reaches the heading list');
    await evaluate(`${q(PICKER)}.scrollIntoView({ block: 'center' })`);
    await shot('4-picker-focus');
    await key('ArrowDown');
    const item = '[data-slot=select-item][value="specifications"]';
    await waitFor(`${q(item)}?.checkVisibility() && document.activeElement === ${q(item)}`, 'the open list');
    equal(await evaluate(`${q(item)}.textContent.trim()`), 'Specifications (#specifications)');
    await shot('5-picker-open');
    await key('Enter');
    await saved((section) => block(section, 'p-see').href === '#specifications', 'the picked link');
    await waitFor(`!${q(item)}?.checkVisibility() && document.activeElement === ${q(PICKER)}`,
      'the heading list closed and focus back on its trigger');
    equal(await evaluate(`${q(HREF)}.value`), '#specifications');
    await shot('6-picker-picked');
    ok(!(await check()).includes('no heading on this page'), 'the link is live now');

    // /live: the heading carries the id, and following the link lands on it.
    const origin = await evaluate('location.origin');
    equal((await send('Page.navigate', { url: `${origin}/live` })).errorText, undefined);
    await waitFor(`document.readyState === 'complete' && !!${q('a[data-block=p-see]')}`);
    equal(await evaluate(`${q('#specifications')}?.dataset.block`), 'p-specs');
    await press('a[data-block=p-see]');
    await waitFor(`location.hash === '#specifications'`);
    const [target, top, end] = await evaluate(`(() => { const target = document.querySelector(':target');
      const end = scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
      return [target?.dataset.block, Math.round(target.getBoundingClientRect().top), end]; })()`);
    equal(target, 'p-specs');
    ok(top >= 0 && (top < 48 || end), `the heading is at the top, or the page scrolled to its end: ${top}`);
    await fits();
    await shot('7-live-followed');

    // Email: the heading's row carries the id, and the link follows it in the email at 100 %.
    equal((await send('Page.navigate', { url: origin })).errorText, undefined);
    await page.ready();
    await surface('email');
    deepEqual(await evaluate(`(() => { const body = ${mailBodyIn()};
      return [body.querySelector('td#specifications')?.dataset.blockId,
        body.querySelector('a[href$="#specifications"]')?.textContent]; })()`), ['p-specs', 'See the specs']);
    ok((await differences(PANEL)).every((row) => !row.includes('See the specs')), 'Email lists no dead link');
    await fits();
    // Where the page already draws the email at 100 % (1280), Open at 100% isn't offered: the link is followed inline.
    const full = await evaluate(`!!${q(`${PANEL} ui-button[aria-label="Open at 100%"] button`)}.checkVisibility()`);
    equal(full, width < 600, 'Open at 100% only while the email is scaled down');
    const slot = full ? 'agility-mail-full-size' : 'agility-mail-content';
    const frame = q(`${PANEL} [data-slot=${slot}] iframe`);
    if (full) await openFullSizeEmail(page, PANEL);
    else await evaluate(`${frame}.scrollIntoView({ block: 'center' })`);
    await send('DOM.getDocument', { depth: 0 });
    await shot('8-email-fullsize');
    // Under load a press can land before the dialog's frame takes input, so it is tried again until the link moves.
    let followed;
    for (let attempt = 0; attempt < 10 && followed?.[0] !== '#specifications'; attempt++) {
      const [x, y] = await inDialogFrame(page.port, send, slot, `(() => {
        const link = document.querySelector('a[href$="#specifications"]');
        link.scrollIntoView({ block: 'center' });
        const { x, y, width, height } = link.getBoundingClientRect();
        return [x + width / 2, y + height / 2]; })()`);
      const [left, upper] = await evaluate(`(() => {
        const frame = ${frame}, box = frame.getBoundingClientRect();
        return [box.x + frame.clientLeft, box.y + frame.clientTop]; })()`);
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x: left + x, y: upper + y, button: 'left', clickCount: 1 });
      }
      for (let i = 0; i < 20 && followed?.[0] !== '#specifications'; i++) {
        await new Promise((done) => setTimeout(done, 50));
        followed = await inDialogFrame(page.port, send, slot,
          `[location.hash, document.querySelector(':target')?.dataset.blockId]`);
      }
    }
    deepEqual(followed.slice(0, 2), ['#specifications', 'p-specs'], 'the email link lands on the heading');
    await shot('9-email-fullsize-followed');
    if (full) {
      await press('ui-button[aria-label="Close email preview"] button');
      await waitFor(`!${frame}?.checkVisibility()`, 'the dialog closed');
    }

    await surface('tui');
    await waitFor(`${q('#tui-preview pre')}?.textContent.includes('#specifications')`, 'Terminal');
    ok((await differences('#tui-preview')).every((row) => !row.includes('See the specs')));
    await fits();
    await shot('10-terminal');
  });
}
