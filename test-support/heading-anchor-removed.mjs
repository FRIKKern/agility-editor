import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { INSPECTOR, PANEL, PICKER, dead, openProduct, q } from './heading-anchor-page.mjs';
import { mailBodyIn } from './mail-frame.mjs';
import { findChrome } from '../scripts/lib/chrome.mjs';

const HREF = '#specifications';
const EMAIL = `See the specs — “See the specs” links to ${HREF}, which has no target in this email. `
  + 'Sent as plain text.';
const NONE = 'No heading has a link target yet. Give one a link target in its Block content to list it here.';
const TITLE = 'removing a linked heading lists the dead link on the Check page, in Email and in Terminal';

/**
 * One look of "removing a linked heading lists the dead link": each look runs four page checks, so each is its own test
 * file (scripts/dev-heading-anchor-removed-<width>-<scheme>.test.mjs) and node --test can run and shard them apart.
 * @param {number} width @param {'light' | 'dark'} scheme
 */
export function removedLook(width, scheme) {
  test(`${TITLE}, ${width} ${scheme}`, {
    timeout: 300000, skip: !findChrome(),
  }, async (st) => {
    const page = await openProduct(st, width, scheme, { anchor: 'specifications' }, HREF);
    const { evaluate, press, select, check, waitFor, saved, shot, surface, differences, fits } = page;
    ok(!(await check()).includes('no heading on this page'), 'the link starts live');

    // Emptying the Link target takes it away, and the link goes dead until it is back.
    const anchor = `${INSPECTOR} input[name=anchor]`;
    const apply = `${INSPECTOR} ui-button[aria-label=Apply] [data-slot=button]`;
    await select('p-specs');
    await evaluate(`Object.assign(${q(anchor)}, { value: '' }).dispatchEvent(new Event('input', { bubbles: true }))`);
    await press(apply);
    await saved((section) => !Object.hasOwn(section.blocks.find(({ id }) => id === 'p-specs'), 'anchor'));
    ok((await check()).includes(`Action ${dead(HREF)}`), 'an emptied target leaves the link dead');
    await select('p-specs');
    await press(`${INSPECTOR} ui-button[aria-label^="Use #"] [data-slot=button]`);
    await press(apply);
    await saved((section) => section.blocks.find(({ id }) => id === 'p-specs').anchor === 'specifications');
    ok(!(await check()).includes('no heading on this page'), 'and live again once it is back');

    await select('p-specs');
    await press(`${INSPECTOR} ui-button[aria-label="Delete block"] [data-slot=button]`);
    await saved((section) => !section.blocks.some(({ id }) => id === 'p-specs'), 'the heading removed');

    const note = await check();
    ok(note.includes(`Action ${dead(HREF)}`), note);
    await evaluate(`${q('#proof-surfaces')}.scrollIntoView({ block: 'center' })`);
    await fits();
    await shot('11-removed-check');

    // The Action's list has nothing to offer now, and says how to get a heading into it.
    await select('p-see');
    await evaluate(`${q(PICKER)}.scrollIntoView({ block: 'center' })`);
    deepEqual(await evaluate(`[${q(PICKER)}.disabled || ${q(PICKER)}.closest('ui-select').hasAttribute('disabled'),
      ${q(`${INSPECTOR} ui-select[aria-label="Link to a heading"]`)}.closest('ui-field')
        .querySelector('ui-field-description').textContent]`), [true, NONE]);
    await shot('12-removed-picker');

    await surface('email');
    ok((await differences(PANEL)).includes(EMAIL), 'Email lists the dead link');
    equal(await evaluate(`${mailBodyIn()}.querySelector('[data-block-id="p-see"] a')`), null, 'sent as text');
    await evaluate(`${q(`${PANEL} [data-slot=agility-surface-differences]`)}.scrollIntoView({ block: 'start' })`);
    await fits();
    await shot('13-removed-email');

    await surface('tui');
    await waitFor(`${q('#tui-preview [data-slot=agility-surface-differences] li')}?.checkVisibility()`, 'Terminal');
    ok((await differences('#tui-preview')).includes(`See the specs — ${dead(HREF)}`), 'Terminal lists it');
    await evaluate(`${q('#tui-preview [data-slot=agility-surface-differences]')}.scrollIntoView({ block: 'start' })`);
    await fits();
    await shot('14-removed-terminal');

    // Its Show leads to the Action's Link URL, where the list of headings sits right below.
    const rows = '#tui-preview [data-slot=agility-surface-differences] li';
    const show = await evaluate(`[...document.querySelectorAll(${JSON.stringify(rows)})]
      .findIndex((row) => row.textContent.includes(${JSON.stringify(dead(HREF))})) + 1`);
    ok(show > 0, 'the dead link has a row');
    await press(`${rows}:nth-child(${show}) [data-slot=button]`);
    await waitFor(`document.activeElement === ${q(`${INSPECTOR} textarea[name=href]`)}`, 'Link URL focused');
    equal(await evaluate('document.activeElement.value'), HREF);
    await shot('15-removed-show-link-url');
  });
}
