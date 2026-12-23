// Email's and Terminal's own controls come before their list of Show buttons: from the surface switch, a keyboard
// user reaches Open at 100% and Next block in a few Tabs, however many differences the page has. The list follows the
// preview on screen too, so what is read first is what Tab reaches first. Shots go to AGILITY_TAB_SHOTS when set.
import { deepEqual } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const SHOTS = process.env.AGILITY_TAB_SHOTS;
// Each unlinked action and each starter heading is a difference with a Show button on both surfaces.
const blocks = [
  ...[1, 2, 3, 4].map((n) => ({ id: `head-${n}`, type: 'heading', heading: 'Write a heading', level: 2 })),
  ...[1, 2, 3, 4, 5].map((n) => ({ id: `link-${n}`, type: 'action', label: `Read part ${n}` })),
].map((block, row) => ({ ...block, wide: [row + 1, 1, row + 2, 13], compact: [row + 1, 1, row + 2, 9] }));
const SWITCH = '[data-slot=agility-surface-bar] ui-segmented-control';
const SHOW = (panel) => `${panel} [data-slot=agility-surface-differences] li [data-slot=button]`;
const SHEET = '[data-slot=agility-mail-sheet]:not([hidden])';
// The preview's own controls. Email's Open at 100% shows only while the email is drawn scaled down.
const surfaces = [
  { value: 'email', panel: '#mail-preview', ready: SHEET, own: ['Email width', 'Dark-mode checks', 'Open at 100%'] },
  { value: 'tui', panel: '#tui-preview', ready: 'pre[tabindex="0"]', own: ['Terminal width', 'Next block'] },
];

/** The whole window to SHOTS, when set. */
async function shot(send, name) {
  if (!SHOTS) return;
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
}

/** What the focused element is called: its label, else its words, else its tag. */
const NAME = `(() => {
  const node = document.activeElement;
  const group = node.closest('[role=radiogroup]');
  const own = node.getAttribute('aria-label') || node.closest('ui-button')?.getAttribute('aria-label');
  return (group ? group.getAttribute('aria-label') : own || node.textContent.trim().slice(0, 40)) || node.localName;
})()`;

test('Email and Terminal put their own controls before the Show buttons, on screen and in Tab order',
  { timeout: 240000, skip: !findChrome() }, async (t) => {
    const look = await lookTab(t, blocks);
    const { evaluate, open, view, send, choose, key } = look;
    const found = [];
    for (const [width, theme] of [[1440, 'light'], [390, 'dark'], [1440, 'dark'], [390, 'light']]) {
      await view(width, theme, 900);
      for (const { value, panel, own, ready } of surfaces) {
        const at = `${value}-${width}-${theme}`;
        await open('/', "document.querySelector('bp-agility')?.readOnly === false", theme);
        await choose(value);
        await until(() => evaluate(`document.querySelectorAll(${JSON.stringify(SHOW(panel))}).length`),
          (shows) => shows >= blocks.length);
        await until(() => evaluate(`Boolean(${query(`${panel} ${ready}`)})`), Boolean);
        // From the chosen surface in the switch, Tab to the first Show, naming each stop. The header's + Block
        // comes first; then each of the preview's controls that shows must come before the Show.
        await evaluate(`${query(`${SWITCH} [role=radio][aria-checked=true]`)}.focus()`);
        const stops = [];
        let seen = true;
        while (stops.length < 40 && !stops.at(-1)?.startsWith('Show')) {
          await key('Tab');
          stops.push(await evaluate(NAME));
          if (!own.includes(stops.at(-1))) continue;
          // Each control is whole and on screen when focused.
          seen &&= await evaluate(`(({ top, bottom }) => top >= 0 && bottom <= innerHeight)(
            document.activeElement.getBoundingClientRect())`);
          await shot(send, `${at}-controls`);
        }
        await evaluate(`document.activeElement.scrollIntoView({ block: 'center' })`);
        await shot(send, `${at}-list`);
        const first = stops.findIndex((stop) => stop.startsWith('Show'));
        const before = stops.slice(0, first < 0 ? stops.length : first);
        const reached = own.filter((name) => before.includes(name));
        // Every control that shows comes before the list, the last within 6 Tabs.
        const open100 = await evaluate(`[...document.querySelectorAll('#mail-preview [data-slot=button]')]
          .some((button) => button.textContent.trim() === 'Open at 100%' && button.checkVisibility())`);
        const missing = own.filter((name) => !reached.includes(name) && (name !== 'Open at 100%' || open100));
        const tabs = Math.max(...reached.map((name) => before.indexOf(name) + 1));
        // The differences are drawn after the preview: below it, or in the column to its left.
        const after = await evaluate(`(() => {
          const list = ${query(`${panel} [data-slot=agility-surface-differences]`)}.getBoundingClientRect();
          const preview = ${query(`${panel} ${value === 'email' ? '[data-slot=agility-mail-content]' : 'pre'}`)}
            .getBoundingClientRect();
          return list.top >= preview.bottom || list.right <= preview.left;
        })()`);
        t.diagnostic(`${at}: ${reached.map((name) => `${name} ${before.indexOf(name) + 1}`).join(', ')} Tabs; `
          + `first Show at ${first + 1} (${stops.slice(0, first + 1).join(' › ')})`);
        // Live page, More, Check page and Publish request stand between the switch and the preview.
        found.push({ at, missing, few: tabs <= 6, seen, after, list: first > 0 });
      }
    }
    deepEqual(found, found.map(({ at }) => ({ at, missing: [], few: true, seen: true, after: true, list: true })));
  });

test('With nothing to preview, or a preview that fails, the differences stay in view after the hidden preview',
  { timeout: 180000, skip: !findChrome() }, async (t) => {
    const look = await lookTab(t, blocks.slice(0, 1));
    const { evaluate, open, view, send, choose } = look;
    const editor = "document.querySelector('bp-agility')";
    const found = [];
    for (const [width, theme] of [[1440, 'light'], [390, 'dark']]) {
      await view(width, theme, 900);
      for (const { value, panel } of surfaces) {
        await look.seed(blocks.slice(0, 1));
        await open('/', `${editor}?.readOnly === false`, theme);
        await choose(value);
        await until(() => evaluate(`document.querySelectorAll(${JSON.stringify(SHOW(panel))}).length`), Boolean);
        const state = (name) => evaluate(`(async () => {
          await new Promise((done) => requestIdleCallback(() => requestAnimationFrame(done)));
          const note = document.querySelector('${panel} > [role=status]');
          const box = document.querySelector('${panel} [data-slot=agility-surface-differences]');
          const preview = box.previousElementSibling;
          return { at: '${value}-${width}-${theme}-${name}', note: note.textContent.split('.')[0],
            hiddenBefore: preview.hidden, shown: box.checkVisibility(), below: box.getBoundingClientRect().top
              >= note.getBoundingClientRect().bottom, words: box.querySelector('p').textContent.split(' ')[0] };
        })()`);
        // The page's only block takes its words from a field with no value yet: readers see nothing.
        const apply = (op) => until(() => evaluate(`${editor}.apply(${JSON.stringify({ ...op, id: 'head-1' })})`),
          Boolean);
        await apply({ op: 'set-block-binding', field: 'intro' });
        await until(() => evaluate(`document.querySelector('${panel} > [role=status]').textContent`),
          (note) => note.startsWith('Nothing to preview yet'));
        found.push(await state('empty'));
        await shot(send, `${value}-${width}-${theme}-empty`);
        // The previews can't copy the saved page: each says so, and saving goes on.
        await evaluate(`window.realClone = structuredClone; window.structuredClone = (value, options) => {
          if (value && 'section' in value && 'fields' in value) throw new Error('x');
          return window.realClone(value, options); }`);
        await apply({ op: 'clear-block-binding' });
        await until(() => evaluate(`document.querySelector('${panel} > [role=status]').textContent`),
          (note) => note.startsWith('Could not build'));
        found.push(await state('failed'));
        await shot(send, `${value}-${width}-${theme}-failed`);
        await evaluate('window.structuredClone = window.realClone');
      }
    }
    t.diagnostic(JSON.stringify(found));
    deepEqual(found.map(({ at, hiddenBefore, shown, below }) => ({ at, hiddenBefore, shown, below })),
      found.map(({ at }) => ({ at, hiddenBefore: true, shown: true, below: true })));
  });
