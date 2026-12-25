// Choose image… adds a picture from the author's computer. A synthetic PNG made here goes in through the file input
// (CDP DOM.setFileInputFiles), shows on the canvas, Email and Terminal, is one undo step and hands focus to Alt text.
// A text file, a file named as a picture that is none and an address that does not load each say what went wrong.
import { equal, match, ok } from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { LOAD_ERROR, notAnImage, unreadable } from '../src/chrome/image-file.js';
import { pressInView } from '../test-support/chrome-env.mjs';
import { openEditor } from '../test-support/details.mjs';
import { EDITOR, keyboard, until } from '../test-support/dev-editor-tab.mjs';
import { mailBodyIn } from '../test-support/mail-frame.mjs';
import { findChrome } from './lib/chrome.mjs';

const PANEL = '[data-slot=agility-block-inspector]';
const SRC = `${PANEL} [name=src]`, ALT = `${PANEL} [name=alt]`, FILE = `${PANEL} input[type=file]`;
const BUTTON = (scope, name) => `${scope} ui-button[aria-label="${name}"] [data-slot=button]`;
const CHOOSE = BUTTON(PANEL, 'Choose image…');
const IMAGE_FIELD = `${PANEL} ui-field:has([name=src])`, PROBLEM = `${IMAGE_FIELD} [role=alert]`;
const WEB = 'bp-agility [data-block-id=img]';
const SURFACE = (value) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
const LOAD_IMAGES = BUTTON('#mail-preview', 'Load images');
const WORDS = 'A test pattern in three bands';
const CAPTURES = process.env.AGILITY_IMAGE_FILE_CAPTURES;
const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const active = (selector) => `document.activeElement.matches(${JSON.stringify(selector)})`;

/** A synthetic w×h PNG in three solid bands. @param {number} w @param {number} h */
function png(w, h) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w);
  header.writeUInt32BE(h, 4);
  header.set([8, 2], 8);
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      rows.set([[200, 40, 40], [40, 160, 40], [40, 40, 200]][Math.floor(x / w * 3)], y * (w * 3 + 1) + 1 + x * 3);
    }
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const LOOKS = /** @type {const} */ ([[1440, 900, 'light'], [1440, 900, 'dark'], [390, 844, 'light'],
  [390, 844, 'dark']]);

for (const [width, height, scheme] of LOOKS) {
  test(`Choose image… adds a picture from the computer at ${width}×${height} in ${scheme}`, {
    timeout: 120000, skip: !findChrome(),
  }, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'agility-image-file-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const files = { pattern: join(dir, 'pattern.png'), notes: join(dir, 'notes.txt'), big: join(dir, 'big.png') };
    await writeFile(files.pattern, png(48, 32));
    await writeFile(files.notes, 'Not a picture.\n');
    // Named .png, but its bytes are no picture.
    await writeFile(files.big, Buffer.alloc(900 * 1024, 7));

    const tab = await openEditor(t, width, scheme, (section) => {
      const figure = section.blocks.find(({ id }) => id === 'img');
      delete figure.src;
      delete figure.alt;
    }, CAPTURES);
    const { evaluate, send, draft, shot } = tab;
    const { press } = keyboard(tab);
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await send('Page.enable');
    await send('Page.setInterceptFileChooserDialog', { enabled: true });
    const reveal = (selector) => evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
    const text = (selector) => evaluate(`${query(selector)}?.checkVisibility() ? ${query(selector)}.textContent : ''`);
    const choose = async (path) => {
      const { result } = await send('Runtime.evaluate', { expression: query(FILE) });
      await send('DOM.setFileInputFiles', { files: [path], objectId: result.objectId });
    };
    const surface = async (value) => {
      await reveal(SURFACE(value));
      await tab.click(SURFACE(value));
      await until(() => evaluate(`${query('[data-slot=agility-surface-bar] ui-segmented-control')}.value
        === ${JSON.stringify(value)}`), `the ${value} surface`);
    };
    const saved = async () => (await draft()).section.blocks.find(({ id }) => id === 'img');
    // The server holds a save before the page has read its reply, and until it has the editor is read-only: undo,
    // redo and Use a web address do nothing. So a save counts once the draft has it and the editor is writable again.
    const stored = (/** @type {(img: any) => boolean} */ check, /** @type {string} */ what) =>
      until(async () => check(await saved()) && await evaluate(`${EDITOR}.readOnly === false`), what);

    await evaluate(`${EDITOR}.select(['img'])`);
    await until(() => evaluate(`${query(WEB)}?.innerText.includes('No image yet') && !!${query(CHOOSE)}`),
      'the empty image and Choose image…');
    await reveal(PANEL);
    await shot('01-empty');

    // The keyboard reaches Choose image… straight after the address, and Enter and Space both open the picker.
    await evaluate(`window.picks = 0; ${query(FILE)}.addEventListener('click', () => window.picks++)`);
    await evaluate(`${query(SRC)}.focus()`);
    await press('Tab');
    ok(await evaluate(active(CHOOSE)), 'Tab from Image URL lands on Choose image…');
    await reveal(IMAGE_FIELD);
    ok(await evaluate(`(() => { const button = ${query(CHOOSE)}, style = getComputedStyle(button);
      return button.matches(':focus-visible') && (style.outlineStyle !== 'none' || style.boxShadow !== 'none');
    })()`), 'the focus ring shows');
    await shot('02-choose-focused');
    await press('Enter');
    await until(() => evaluate('window.picks === 1'), 'Enter opens the file picker');
    const space = { key: ' ', code: 'Space', windowsVirtualKeyCode: 32 };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...space, text: ' ' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...space });
    await until(() => evaluate('window.picks === 2'), 'Space opens the file picker');

    // Wrong files are refused with what went wrong, and the draft keeps no image.
    await choose(files.notes);
    await until(async () => await text(PROBLEM) === notAnImage('notes.txt'), 'the not-an-image error');
    await reveal(IMAGE_FIELD);
    await shot('03-not-an-image');
    await choose(files.big);
    await until(async () => await text(PROBLEM) === unreadable('big.png'), 'the not-a-picture error');
    await shot('04-unreadable');
    equal((await saved()).src, undefined, 'a refused file never reaches the draft');

    // A real image goes in as one patch, shows as its description and hands focus to Alt text.
    await choose(files.pattern);
    await until(() => evaluate(active(ALT)), 'focus on Alt text');
    equal(await text(PROBLEM), '', 'the earlier error clears');
    equal(await evaluate(`${query(SRC)}.value`), 'Embedded image (PNG, 48 × 32)');
    await until(() => evaluate(`${query(`${WEB} img`)}?.naturalWidth === 48`), 'the picture on the canvas');
    match(await evaluate(`${query(`${WEB} img`)}.getAttribute('src')`), /^data:image\/png;base64,/);
    await stored(({ src }) => /^data:image\/png;base64,/.test(src ?? ''), 'the saved draft');
    await reveal(IMAGE_FIELD);
    await shot('05-chosen');

    // Proof still asks for alt text, as it does for any image without it.
    await reveal('#check [data-slot=button]');
    await tab.click('#check [data-slot=button]');
    // The server renders the page at 5 widths, which under load takes longer than a click's 8 s.
    const proved = `!/^(Not checked yet|Checking)/.test(${query('#proof-state')}.textContent)`;
    await until(() => evaluate(proved), 'the Proof', 30000);
    equal(await evaluate(`${query('#proof-state')}.textContent`), 'Blocked');
    match(await evaluate(`${query('#proof-status')}.innerText`), /has no alt text/);
    await reveal('#proof-status');
    await shot('05b-proof-asks-alt');

    equal(await evaluate(`${EDITOR}.undo()`), true);
    await until(() => evaluate(`${query(WEB)}?.innerText.includes('No image yet')`), 'one undo removes the image');
    await stored(({ src }) => src === undefined, 'the draft without the image');
    await until(() => evaluate(`${EDITOR}.canRedo()`), 'the undo settled');
    equal(await evaluate(`${EDITOR}.redo()`), true);
    await until(() => evaluate(`${query(`${WEB} img`)}?.naturalWidth === 48`), 'redo brings it back');
    await stored(({ src }) => /^data:image\/png;base64,/.test(src ?? ''), 'the draft with the image again');

    // Proof still asks for alt text until the author writes it.
    await evaluate(`${query(ALT)}.focus()`);
    await send('Input.insertText', { text: WORDS });
    await press('Enter');
    await stored(({ alt }) => alt === WORDS, 'the alt text saved');
    await reveal(WEB);
    await shot('06-web');

    await surface('email');
    await reveal('#mail-preview');
    const picture = `${mailBodyIn()}.querySelector('[data-block-id=img] img')`;
    equal(await evaluate(`${picture}?.getAttribute('src')`), `data:image/png;base64,${png(48, 32).toString('base64')}`);
    equal(await evaluate(`${picture}?.alt`), WORDS);
    await shot('07-email-images-off');
    if (await evaluate(`${query(LOAD_IMAGES)}?.checkVisibility() ?? false`)) await tab.click(LOAD_IMAGES);
    await shot('08-email-images-on');
    await surface('tui');
    await until(() => evaluate(`${query('#tui-preview pre')}?.textContent.includes(${JSON.stringify(WORDS)})`),
      'Terminal names the image by its alt text');
    await reveal('#tui-preview');
    await shot('09-terminal');
    await surface('web');

    // An address that does not load says so once applied.
    await evaluate(`${EDITOR}.select(['img'])`);
    await reveal(PANEL);
    // Back on Web the page moves up, and the form gets its height a frame or two later (inspector-sheet-room.js). A
    // button measured before that is elsewhere when the press comes. So it is pressed as an author does it, once it
    // holds still, and a press that something else gets says what that was.
    await evaluate(`(async () => {
      for (let i = 0; i < 4; i++) await new Promise((done) => requestAnimationFrame(done));
    })()`);
    await pressInView(tab, BUTTON(PANEL, 'Use a web address'));
    await until(() => evaluate(active(SRC)), 'the open address field');
    await send('Input.insertText', { text: '/no-such-image.png' });
    await press('Enter');
    await stored(({ src }) => src === '/no-such-image.png', 'the broken address saved');
    await until(async () => await text(PROBLEM) === LOAD_ERROR, 'the could-not-load error');
    await reveal(IMAGE_FIELD);
    await shot('10-broken-url');
  });
}
