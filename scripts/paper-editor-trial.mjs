// Step 0 of O1-AG-RICH-CANVAS-01: can the shared paper editor edit ONE paragraph in place on Agility's canvas?
// Mounts each of its two elements in the start page's paragraph in a real Chrome, drives them with real keys and
// prints what happened. It reports; it does not judge. Hosted CI only: node --test scripts/paper-editor-trial-*.mjs
// The editor has no published tarball, so its built bytes come from a pinned commit and are held to a hash.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { keyboard, openEditor } from '../test-support/dev-editor-tab.mjs';
import { PAGE } from './paper-editor-trial-page.mjs';

const SHA = 'da3f899fd840af86c3eb461e6b81e874ed0c09c6';
const SHA256 = '9fc8edc83d9bf1b0a36d560fc48b95e93ebaeaaab2a5e167314c1a7c02c321c2';
const BYTES = `https://raw.githubusercontent.com/FRIKKern/barkpark/${SHA}/api/priv/static/assets/`
  + 'bp-paper-editor.bundle.js';
export const ID = 'p1';
const CTRL = 2, SHIFT = 8;
const WORDS = 'A lamp should light the page and not the room, so we made the shade deep and the arm long. ';
const MARKED = 'Read the guide', AFTER = ' before you hang it.';
export const VOCABULARY = { styles: ['normal'], lists: [], marks: ['em'], annotations: [{ name: 'link' }], of: [] };

const WORD = '<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p.MsoNormal{margin:0}</style></head>'
  + '<body><!--StartFragment--><p class="MsoNormal"><b><span lang="EN-GB">Heavy</span></b><span> words, </span>'
  + '<i><span>soft</span></i><span> words<o:p></o:p></span></p><p class="MsoNormal"><span>and a second line'
  + '</span></p><!--EndFragment--></body></html>';
const WEB = '<meta charset="utf-8"><span style="font-weight:700">Heavy</span> words, <em>soft</em> words and '
  + '<a href="https://example.com/a">a link</a> and <a href="javascript:alert(1)">a trap</a>';

export async function serve() {
  const res = await fetch(BYTES);
  assert.equal(res.status, 200);
  const body = Buffer.from(await res.arrayBuffer());
  assert.equal(createHash('sha256').update(body).digest('hex'), SHA256);
  const server = createServer((_req, out) => {
    out.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
    out.end(body);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return { server, url: `http://127.0.0.1:${port}/editor.js`, body };
}

/** @param {'bp-paper-editor' | 'bp-paper-canvas'} kind */
export function trial(kind) {
  for (const width of [1440, 390]) test(`${kind} in one paragraph at ${width}`, { timeout: 120000 }, async (t) => {
    const { server, url, body } = await serve();
    t.after(() => server.close());
    const tab = await openEditor(t, width, 'light', undefined, process.env.AGILITY_EVIDENCE_DIR);
    const { send, evaluate, shot } = tab, { press } = keyboard(tab);
    const say = (what, value) => t.diagnostic(`${kind} ${width} ${what}: ${JSON.stringify(value)}`);
    const T = (code) => evaluate(`window.trial.${code}`);
    const back = async () => {
      const key = { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 };
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
    };
    const type = async (words) => { for (const c of words) await press(c); };
    const settle = () => sleep(450);
    const runs = [{ text: WORDS }, { text: MARKED, italic: true, href: 'https://example.com/guide' }, { text: AFTER }];
    const length = WORDS.length + MARKED.length + AFTER.length;
    const mount = async (content = runs) => {
      const seen = await T(`mount(${JSON.stringify(kind)}, ${JSON.stringify(content)})`);
      await T('el.focusSelection()');
      return seen;
    };

    say('page script bytes before', await evaluate(`performance.getEntriesByType('resource')
      .filter((e) => /\\.m?js(\\?|$)/.test(e.name)).reduce((n, e) => n + e.decodedBodySize, 0)`));
    say('editor bytes raw, gzip, brotli', [body.length, gzipSync(body, { level: 9 }).length,
      brotliCompressSync(body).length]);
    for (const rate of [4, 1]) {
      await send('Emulation.setCPUThrottlingRate', { rate });
      if (rate === 4) {
        say('load ms, 4x slower CPU', await evaluate(`(async () => {
          window.BP_PAPER_EDITOR_NO_INJECT = true;
          const start = performance.now(), script = document.createElement('script');
          script.src = ${JSON.stringify(url)};
          await new Promise((done, fail) => {
            script.onload = done; script.onerror = fail; document.head.append(script);
          });
          return Math.round(performance.now() - start);
        })()`));
      }
    }
    await evaluate(`(${PAGE})(${JSON.stringify(ID)}, ${JSON.stringify(VOCABULARY)})`);
    await evaluate(`document.querySelector('[data-block-id=${ID}]').scrollIntoView({ block: 'center' })`);
    await shot(`${kind}-0-page`);

    const look = await mount();
    say('mount ms', look.ms);
    say('lines before and after', [look.before, look.after]);
    say('caret after focusSelection()', await T('caret()'));
    await shot(`${kind}-1-open`);

    // A click between two words puts the caret there, and the canvas does not start a drag.
    const at = await evaluate(`(() => { trial.select(7); const r = getSelection().getRangeAt(0).getBoundingClientRect();
      getSelection().removeAllRanges(); return { x: r.left, y: r.top + r.height / 2 }; })()`);
    for (const event of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type: event, ...at, button: 'left', clickCount: 1 });
    }
    await sleep(100);
    say('caret after a click at 7', [await T('caret()'), await evaluate('document.activeElement.className')]);

    // Italic on selected words, then type on; link on selected words.
    await mount();
    await T('select(2, 6)');
    await sleep(60);
    await press('i', CTRL);
    await sleep(60);
    await shot(`${kind}-2-italic`);
    say('controls it draws over a selection', await T('chrome()'));
    await press('ArrowRight');
    await type(' new');
    await settle();
    say('italic, then typing', [await T('words()'), await T('ops')]);
    await T('select(11, 16)');
    await sleep(60);
    await press('k', CTRL);
    await sleep(60);
    say('Mod+K', [await T('events'), await T('keys.slice(-2)'), await T('chrome()')]);
    await shot(`${kind}-3-link`);

    await mount();
    await T('select(2, 6)');
    await sleep(60);
    await press('b', CTRL);
    await settle();
    say('Mod+B', [await T('html()'), await T('ops')]);

    // Enter inside the linked, italic words.
    await mount();
    await T(`select(${WORDS.length + 4})`);
    await sleep(60);
    await press('Enter');
    await settle();
    say('Enter in the link', [await T('words()'), await T('ops'), await T('keys'), await T('chrome()')]);
    await shot(`${kind}-4-enter`);

    for (const [name, from, key, modifiers] of [['Shift+Enter', 7, 'Enter', SHIFT], ['Escape', 7, 'Escape', 0],
      ['ArrowUp on the first line', 0, 'ArrowUp', 0], ['ArrowDown on the last line', length, 'ArrowDown', 0]]) {
      await mount();
      await T(`select(${from})`);
      await sleep(60);
      await press(/** @type {string} */ (key), /** @type {number} */ (modifiers));
      await settle();
      say(String(name), [await T('keys'), await T('caret()'), await T('ops'), await T('el.isConnected')]);
    }
    await mount();
    await T('select(0)');
    await sleep(60);
    await back();
    await settle();
    say('Backspace at the start', [await T('keys'), (await T('words()')).length, await T('ops')]);

    // Undo and redo, with typing the plain box would keep exactly as typed.
    await mount([{ text: 'Start' }]);
    await T('select(5)');
    await sleep(60);
    await type(' -- "so" ... 1/2 (c) /x #y [[z');
    await settle();
    say('typed -- "so" ... 1/2 (c) /x #y [[z', [await T('words()'), await T('chrome()')]);
    await press('z', CTRL);
    await settle();
    say('undo', await T('words()'));
    await press('z', CTRL | SHIFT);
    await settle();
    say('redo', await T('words()'));

    await mount();
    await T('select(2)');
    await sleep(60);
    await send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
    await send('Input.imeSetComposition', { text: 'にほん', selectionStart: 3, selectionEnd: 3 });
    await send('Input.insertText', { text: '日本' });
    await settle();
    say('Japanese at 2', [(await T('words()'))[0].slice(0, 12), (await T('ops')).length]);

    for (const [name, html, text] of [['Word', WORD, 'Heavy words, soft words\nand a second line'],
      ['web page', WEB, 'Heavy words, soft words and a link and a trap']]) {
      await mount();
      await T('select(2)');
      await sleep(60);
      await T(`paste(${JSON.stringify(html)}, ${JSON.stringify(text)})`);
      await settle();
      say(`paste from ${name}`, [await T('html()'), await T('events')]);
    }
  });
}
