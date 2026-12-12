// Email's and Terminal's own controls come before their list of Show buttons: from the surface switch, a keyboard
// user reaches Open at 100% and Next block in a few Tabs, however many differences the page has. The list follows the
// preview on screen too, so what is read first is what Tab reaches first. Shots go to AGILITY_TAB_SHOTS when set.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const SHOTS = process.env.AGILITY_TAB_SHOTS;
// Each unlinked action and each starter heading is a difference with a Show button on both surfaces.
const blocks = [
  ...[1, 2, 3, 4, 5].map((n) => ({ id: `link-${n}`, type: 'action', label: `Read part ${n}` })),
  ...[1, 2, 3, 4].map((n) => ({ id: `head-${n}`, type: 'heading', heading: 'Write a heading', level: 2 })),
].map((block, row) => ({ ...block, wide: [row + 1, 1, row + 2, 13], compact: [row + 1, 1, row + 2, 9] }));
const SWITCH = '[data-slot=agility-surface-bar] ui-segmented-control';
const SHOW = (panel) => `${panel} [data-slot=agility-surface-differences] li [data-slot=button]`;
const SHEET = '[data-slot=agility-mail-sheet]:not([hidden])';
const surfaces = [
  { value: 'email', panel: '#mail-preview', target: 'Open at 100%', ready: SHEET },
  { value: 'tui', panel: '#tui-preview', target: 'Next block', ready: 'pre[tabindex="0"]' },
];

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
    const shot = async (name) => {
      if (!SHOTS) return;
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
    };
    const counts = [];
    for (const [width, theme] of [[1440, 'light'], [390, 'dark'], [1440, 'dark'], [390, 'light']]) {
      await view(width, theme, 900);
      for (const { value, panel, target, ready } of surfaces) {
        const at = `${value}-${width}-${theme}`;
        await open('/', "document.querySelector('bp-agility')?.readOnly === false", theme);
        await choose(value);
        await until(() => evaluate(`document.querySelectorAll(${JSON.stringify(SHOW(panel))}).length`),
          (shows) => shows >= blocks.length);
        await until(() => evaluate(`Boolean(${query(`${panel} ${ready}`)})`), Boolean);
        // From the chosen surface in the switch, Tab until the preview's control, naming each stop.
        await evaluate(`${query(`${SWITCH} [role=radio][aria-checked=true]`)}.focus()`);
        const stops = [];
        for (let tab = 0; tab < 40 && stops.at(-1) !== target; tab++) {
          await key('Tab');
          stops.push(await evaluate(NAME));
        }
        counts.push(`${at}: ${stops.length} Tabs (${stops.join(' › ')})`);
        equal(stops.at(-1), target, at);
        ok(stops.length <= 3, `${at}: ${stops.length} Tabs: ${stops.join(' › ')}`);
        ok(!stops.some((stop) => stop.startsWith('Show')), at);
        // The focused control is whole and on screen, with the differences drawn after the preview.
        deepEqual(await evaluate(`(() => {
          const box = document.activeElement.getBoundingClientRect();
          const list = ${query(`${panel} [data-slot=agility-surface-differences]`)}.getBoundingClientRect();
          const preview = ${query(`${panel} ${value === 'email' ? '[data-slot=agility-mail-content]' : 'pre'}`)}
            .getBoundingClientRect();
          return [box.top >= 0 && box.bottom <= innerHeight, list.top >= preview.bottom || list.right <= preview.left];
        })()`), [true, true], at);
        await shot(`${at}-controls`);
        // Then the list: Tab on past the preview reaches the first Show.
        for (let tab = 0; tab < 6 && !(await evaluate(NAME)).startsWith('Show'); tab++) await key('Tab');
        ok((await evaluate(NAME)).startsWith('Show'), `${at}: no Show after the preview`);
        await evaluate(`document.activeElement.scrollIntoView({ block: 'center' })`);
        await shot(`${at}-list`);
      }
    }
    t.diagnostic(counts.join('\n'));
  });
