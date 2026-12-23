import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { openTab, freePort } from '../src/element/chrome-harness.mjs';
import { MORE, resetPage } from '../test-support/reset.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

// An author builds a 17-block page and presses Reset, which waits in More. Reset asks first, Escape keeps the page,
// a confirmed reset says what happened, and Undo reset brings the 17 blocks back; a page still at the start resets
// without a question, and a failed reset says so and keeps the page. With AGILITY_EVIDENCE_DIR set it runs at both
// widths in both schemes and saves <what>-<width>-<scheme>.png there.
const DIR = process.env.AGILITY_EVIDENCE_DIR;
const RUNS = DIR ? [[1280, 'light'], [1280, 'dark'], [390, 'light'], [390, 'dark']] : [[1280, 'light'], [390, 'dark']];
const RESET = '#reset [data-slot=button]';
const UNDO = '#undo-reset [data-slot=button]';
const BAR_UNDO = 'bp-agility ui-button[aria-label=Undo]';
const BAR_REDO = 'bp-agility ui-button[aria-label=Redo]';
const BLOCK = 'bp-agility [data-slot=agility-block]';
const EXTRA = Array.from({ length: 13 }, (_, i) =>
  ({ type: 'paragraph', id: `extra${i + 1}`, text: `Note ${i + 1}.` }));

test('Reset asks before removing work, and Undo reset brings the page back', { skip: !findChrome(), timeout: 180000 },
  async (t) => {
    const port = await freePort();
    let pid, tab;
    t.after(async () => { try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); } });
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { evaluate, send, click, key } = tab;
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.waitFrames = async (condition, message) => {
        for (let frame = 0; frame < 300; frame++) {
          if (condition()) return;
          await new Promise((done) => requestAnimationFrame(done));
        }
        throw new Error(message);
      };
    ` });
    const wait = (condition) => evaluate(`waitFrames(() => ${condition}, ${JSON.stringify(condition)})`);
    const text = (id) => evaluate(`document.getElementById('${id}').textContent`);
    const focusIn = (selector) => evaluate(`!!document.activeElement?.closest(${JSON.stringify(selector)})`);
    const CONTENT = '#reset-dialog [data-slot=dialog-content]';
    const dialogOpen = () => evaluate(`document.querySelector('${CONTENT}').hasAttribute('data-open')`);
    const press = async (selector) => {
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
      await key(' ', 'Space');
    };
    // Reset waits in More, away from Check page: open More from the keyboard, then press Reset.
    const pressReset = async () => {
      await press(MORE);
      await wait(`document.querySelector('${RESET}').getClientRects().length > 0`);
      await press(RESET);
    };

    for (const [width, scheme] of RUNS) {
      const server = await startDevServer(0);
      try {
        const draft = () => fetch(new URL('/api/draft', server.url)).then((res) => res.json());
        const shot = async (what) => {
          if (!DIR) return;
          const { data } = await send('Page.captureScreenshot', { format: 'png' });
          await writeFile(join(DIR, `${what}-${width}-${scheme}.png`), Buffer.from(data, 'base64'));
        };
        await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
        assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
        await wait("document.readyState === 'complete' && !!customElements.get('ui-dialog') "
          + "&& document.querySelector('bp-agility')?.readOnly === false");
        await evaluate("window.editor = document.querySelector('bp-agility'); document.fonts.ready");

        // Nothing to reset: no question, no request, and the page says why.
        await pressReset();
        assert.equal(await dialogOpen(), false, `${width} ${scheme}: the starting page needs no confirmation`);
        assert.equal(await text('reset-status'), 'Nothing to reset: the page already has its 4 blocks.');
        assert.equal((await draft()).rev, '1');
        await evaluate('scrollTo(0, 0)');
        await shot('empty');

        // The author's 17 blocks.
        const ops = EXTRA.map((block, i) => ({ op: 'insert-after', afterId: i ? EXTRA[i - 1].id : 'a1', block }));
        assert.equal(await evaluate(`editor.apply(${JSON.stringify(ops)}, 'Add notes')`), true);
        await wait("!editor.readOnly && editor.rev === '2'");
        assert.equal((await draft()).section.blocks.length, 17);

        // Reset asks; the dialog takes focus and Escape keeps the page, with focus back on More.
        await pressReset();
        await wait(`document.activeElement?.closest('${CONTENT}')`);
        assert.equal(await dialogOpen(), true);
        assert.equal(await text('reset-detail'),
          'Your 17 blocks will be removed. Undo reset brings them back until you reload the page.');
        const box = await evaluate(`(() => {
          const r = document.querySelector('${CONTENT}').getBoundingClientRect();
          return { left: r.left, right: r.right };
        })()`);
        assert.ok(box.left >= 0 && box.right <= width, `${width}: the dialog fits the view ${JSON.stringify(box)}`);
        await shot('dialog');
        await key('Escape');
        await wait(`!document.querySelector('${CONTENT}').hasAttribute('data-open')`);
        assert.equal(await focusIn('#more'), true, 'Escape returns focus to More, where Reset waits');
        const kept = await draft();
        assert.equal(kept.rev, '2');
        assert.equal(kept.section.blocks.length, 17);

        // Confirmed: Tab from Cancel to Reset, the page goes back to the start, and the status says how to undo it.
        await pressReset();
        await wait(`document.activeElement?.closest('${CONTENT}')`);
        assert.equal(await evaluate('document.activeElement.textContent'), 'Cancel', 'the safe answer has focus');
        await key('Tab');
        assert.equal(await evaluate('document.activeElement.textContent'), 'Reset');
        await key(' ', 'Space');
        await wait("!editor.readOnly && editor.rev === '3'");
        assert.equal(await evaluate('editor.section.blocks.length'), 4);
        assert.equal(await text('reset-status'),
          'The page is back to its 4 blocks. Undo reset brings back your 17 blocks until you reload. '
            + '⌘Z (or Ctrl+Z) works too.');
        assert.equal(await evaluate("document.getElementById('reset-status').getAttribute('role')"), 'status');
        assert.equal(await focusIn('#more'), true, 'focus is back on More after the reset');
        await evaluate('scrollTo(0, 0)');
        await shot('reset');

        // Undo reset brings every block back, saved.
        await press(UNDO);
        await wait("!editor.readOnly && editor.rev === '4'");
        assert.deepEqual((await draft()).section, kept.section);
        assert.equal(await evaluate('editor.section.blocks.length'), 17);
        assert.equal(await text('reset-status'), 'Reset undone: the page has its 17 blocks again.');
        assert.equal(await evaluate("document.getElementById('undo-reset').hidden"), true);
        await evaluate('scrollTo(0, 0)');
        await shot('undone');

        // Reset starts Undo over, so the bar's Undo and ⌘Z (here Ctrl+Z) take Undo reset's place: ⌘Z from More,
        // where Reset leaves focus, the bar's Undo by the keyboard, then ⌘Z on a selected block, which has no step of
        // its own. Once undone, each is plain Undo again.
        const barUndo = (button = BAR_UNDO) => evaluate(`(() => {
          const host = document.querySelector('${button}');
          return [host.hasAttribute('disabled'), host.querySelector('[data-slot=button]').title];
        })()`);
        assert.deepEqual(await barUndo(), [true, 'Undo'], 'Undo reset gave the bar its Undo back');
        let rev = 4;
        for (const how of ['keys', 'bar', 'block']) {
          await pressReset();
          await wait(`document.activeElement?.closest('${CONTENT}')`);
          await key('Tab');
          await key(' ', 'Space');
          await wait(`!editor.readOnly && editor.rev === '${++rev}'`);
          assert.deepEqual(await barUndo(), [false, 'Undo: reset'], `${how}: the bar offers to undo the reset`);
          if (how === 'block') await click(BLOCK);
          if (how === 'bar') await press(`${BAR_UNDO} [data-slot=button]`);
          else {
            assert.equal(await focusIn(how === 'keys' ? '#more' : BLOCK), true);
            await key('z', 'KeyZ', 2);
          }
          await wait(`!editor.readOnly && editor.rev === '${++rev}'`);
          assert.deepEqual((await draft()).section, kept.section, `${how}: every block is back`);
          assert.equal(await text('reset-status'), 'Reset undone: the page has its 17 blocks again.');
          assert.equal(await evaluate("document.getElementById('undo-reset').hidden"), true);
          assert.deepEqual(await barUndo(), [true, 'Undo'], `${how}: one press, one undo`);
          if (how !== 'block') assert.equal(await focusIn(how === 'keys' ? '#more' : BAR_UNDO), true, how);
        }

        // After Undo reset, Redo resets again: ⌘⇧Z (here Ctrl+Shift+Z) from More, the bar's Redo, ⌘⇧Z on a block.
        for (const how of ['keys', 'bar', 'block']) {
          assert.deepEqual(await barUndo(BAR_REDO), [false, 'Redo: reset'], `${how}: Redo offers the reset again`);
          if (how === 'bar') await press(`${BAR_REDO} [data-slot=button]`);
          else {
            await (how === 'keys' ? evaluate(`document.querySelector('${MORE}').focus()`) : click(BLOCK));
            await key('Z', 'KeyZ', 10);
          }
          await wait(`!editor.readOnly && editor.rev === '${++rev}'`);
          assert.equal(await evaluate('editor.section.blocks.length'), 4);
          assert.equal(await text('reset-status'), 'Redid: reset the page.');
          assert.equal(await evaluate("document.getElementById('undo-reset').hidden"), false);
          assert.deepEqual([await barUndo(), await barUndo(BAR_REDO)], [[false, 'Undo: reset'], [true, 'Redo']]);
          if (how !== 'block') assert.equal(await focusIn(how === 'keys' ? '#more' : BAR_REDO), true, how);
          if (how === 'keys') await shot('redid');
          await key('z', 'KeyZ', 2);
          await wait(`!editor.readOnly && editor.rev === '${++rev}'`);
          assert.deepEqual((await draft()).section, kept.section, `${how}: ⌘Z brings every block back again`);
        }

        // A reset the server refuses says so plainly and keeps the page.
        await evaluate(`(() => {
          const real = window.fetch;
          window.fetch = (path, options) => path === '/api/reset'
            ? Promise.resolve(Response.json({ error: 'The disk is full.' }, { status: 500 })) : real(path, options);
        })()`);
        await resetPage(evaluate, click);
        await wait("document.getElementById('reset-status').textContent.startsWith('Could not')");
        assert.equal(await text('reset-status'), 'Could not reset the page. The page is unchanged. The disk is full.');
        assert.equal(await evaluate('editor.section.blocks.length'), 17);
        assert.equal((await draft()).rev, String(rev));
        await evaluate('scrollTo(0, 0)');
        await shot('error');
      } finally {
        await server.close();
      }
    }
  });
