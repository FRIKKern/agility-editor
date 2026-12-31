import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../scripts/lib/chrome.mjs';
import { keyboard, openEditor, until } from '../test-support/dev-editor-tab.mjs';

const CHECK = '#check [data-slot=button]';
const TRIGGERS = [
  ['more', '#more [data-slot=popover-trigger]'],
  ['block', '[data-slot=agility-block-popover] [data-slot=popover-trigger]'],
];
const node = (selector) => `document.querySelector(${JSON.stringify(selector)})`;

for (const [width, height] of [[1440, 900], [390, 844]]) {
  for (const scheme of ['light', 'dark']) {
    test(`page popover triggers match Check page at ${width}×${height} in ${scheme}`, {
      skip: !findChrome(), timeout: 105000,
    }, async (t) => {
      const { evaluate, send, key, shot } = await openEditor(
        t, width, scheme, undefined, process.env.AGILITY_EVIDENCE_DIR,
      );
      const { press } = keyboard({ send });
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await until(() => evaluate(`innerWidth === ${width} && innerHeight === ${height}
        && matchMedia('(prefers-color-scheme: ${scheme})').matches
        && document.fonts.status === 'loaded' && ${node(CHECK)}?.disabled === false
        && ${TRIGGERS.map(([, selector]) => `${node(selector)}?.getAttribute('aria-expanded') === 'false'`)
          .join(' && ')}`), 'the page buttons');

      const styles = (selector) => evaluate(`(() => {
        const s = getComputedStyle(${node(selector)});
        return {
          corner: [s.clipPath, s.borderRadius],
          ring: [s.boxShadow, s.outlineStyle === 'none' ? null
            : [s.outlineStyle, s.outlineWidth, s.outlineOffset, s.outlineColor]],
        };
      })()`);
      const hover = async (selector) => {
        const { x, y } = await evaluate(`(() => {
          const r = ${node(selector)}.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        })()`);
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
        await until(() => evaluate(`${node(selector)}.matches(':hover')`), `${selector} to be hovered`);
      };
      // One lap of the page at most. How many stops it has isn't this test's matter: Tab into the canvas chooses a
      // block, whose fields are stops too. Past the last stop the browser has the focus, and may give it to the first
      // one a moment later by itself: the next Tab waits for that, or it would go past a stop nobody read.
      const tabTo = async (selector) => {
        /** @type {string[]} */ const stops = [];
        await evaluate('window.lapFrom = document.activeElement; true');
        for (let step = 0; step < 60; step++) {
          await key('Tab');
          const { there, lap, name } = await evaluate(`(async () => {
            for (let i = 0; i < 25 && document.activeElement === document.body; i++) {
              await new Promise((done) => setTimeout(done, 20));
            }
            const at = document.activeElement;
            return { there: ${node(selector)}.matches(':focus-visible'), lap: at !== document.body && at === lapFrom,
              name: (at.getAttribute('aria-label') || at.textContent).trim().slice(0, 24) || at.localName }; })()`);
          stops.push(name);
          if (there) { t.diagnostic(`${width} ${scheme}, ${stops.length} Tabs: ${stops.join(' › ')}`); return; }
          if (lap) break;
        }
        ok(false, `Tab did not reach ${selector}: ${stops.join(' › ')}`);
      };

      const rest = await styles(CHECK);
      notEqual(rest.corner[0], 'none', 'Check page has stepped corners');
      for (const [name, selector] of TRIGGERS) {
        deepEqual(await styles(selector), rest, `${name} at rest`);
      }
      await shot('rest');

      await hover(CHECK);
      const hovered = await styles(CHECK);
      for (const [name, selector] of TRIGGERS) {
        await hover(selector);
        deepEqual(await styles(selector), hovered, `${name} on hover`);
        await shot(`${name}-hover`);
      }
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 });

      await tabTo(CHECK);
      const focused = await styles(CHECK);
      ok(focused.ring[0].includes('inset'), 'Check page has an inset focus ring');
      for (const [name, selector] of TRIGGERS) {
        await tabTo(selector);
        deepEqual(await styles(selector), focused, `${name} on keyboard focus`);
        await shot(`${name}-focus`);
        for (const activation of ['Enter', 'Space']) {
          const trigger = node(selector);
          if (activation === 'Enter') await press('Enter');
          else await key(' ', 'Space');
          await until(() => evaluate(`${trigger}.getAttribute('aria-expanded') === 'true'`),
            `${name} to open with ${activation}`);
          await until(() => evaluate(`${trigger}.closest('ui-popover')
            .querySelector('ui-popover-content').contains(document.activeElement)`), `focus in ${name}`);
          deepEqual(await styles(selector), rest, `${name} while open`);
          if (activation === 'Enter') await shot(`${name}-open`);
          await key('Escape');
          await until(() => evaluate(`${trigger}.getAttribute('aria-expanded') === 'false'
            && ${trigger}.matches(':focus-visible')`), `focus back on ${name}`);
          equal(await evaluate(`document.activeElement === ${trigger}`), true);
          deepEqual(await styles(selector), focused, `${name} after Escape`);
        }
      }
    });
  }
}
