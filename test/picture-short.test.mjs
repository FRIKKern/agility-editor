import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { mountLineSaid } from '../src/chrome/panel-line-said.js';
import { EMPTY, story } from '../test-support/first-picture-app.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';
import { file, pictures } from '../test-support/new-picture.mjs';
import { PIXEL } from '../test-support/picture-panel.mjs';

// Give the real bar one line, ten pixels a letter. layout.css draws data-said over the full text.
function bar(width = 410) {
  const line = view.document.querySelector('[data-slot=agility-said-line]');
  for (const node of line.querySelectorAll('p')) {
    Object.defineProperties(node, { offsetHeight: { value: 1 }, clientWidth: { value: width },
      scrollWidth: { get: () => (node.dataset.said ?? node.textContent).length * 10 } });
  }
  return (full, short) => {
    const node = [...line.querySelectorAll('p')].find(p => p.textContent === full && !p.closest('[hidden]'));
    ok(node, line.textContent);
    equal(node.dataset.said, short);
    ok(node.scrollWidth <= node.clientWidth);
  };
}

const formats = 'Choose a PNG, JPEG, GIF, WebP or AVIF file.';
const svg = 'SVG files can’t be added from your computer. ' + formats;
for (const width of [410, 1000]) test(`dropping an SVG in a bar of ${width} px`, async t => {
  const me = pictures(t, await own(t, [], { section: startPage() })), says = bar(width);
  const icon = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="5"/></svg>';
  ok(await me.drop('p1', new view.File([icon], 'map.svg', { type: 'image/svg+xml' }), 0));
  says(svg, width === 410 ? 'SVG not added. Choose a PNG or JPEG.' : undefined);
});

test('a file the page can’t show can still be an image', async t => {
  const me = pictures(t, await own(t, [], { section: startPage() })), says = bar();
  const bitmap = new view.File(['P1\n1 1\n1\n'], 'dot.pbm', { type: 'image/x-portable-bitmap' });
  ok(await me.drop('p1', bitmap, 0));
  says('“dot.pbm” is not an image the page can show. ' + formats, '“dot.pbm” can’t be added.');
});

test('the bar names the text file it couldn’t add', async t => {
  const me = pictures(t, await own(t, [], { section: startPage() })), says = bar();
  ok(await me.drop('p1', new view.File(['Notes'], 'notes.txt', { type: 'text/plain' }), 0));
  says('“notes.txt” is not an image the page can show. ' + formats, '“notes.txt” can’t be added.');
});

test('a photo loses detail before the page is full', async t => {
  const section = startPage();
  section.blocks.find(b => b.id === 'p1').text = 'a'.repeat(800000);
  const me = pictures(t, await own(t, [], { section })), says = bar();
  // Simulate encoding a large photo. The sharper JPEG won’t fit. Its smaller copy looks different.
  const bytes = Buffer.from(PIXEL);
  bytes.writeUInt32BE(5000, 16);
  bytes.writeUInt32BE(4000, 20);
  const canvas = view.HTMLCanvasElement.prototype;
  view.createImageBitmap = async blob => ({ width: 9, height: 9, type: blob.type, close() {} });
  let shade;
  canvas.getContext = () => ({ clearRect() {}, drawImage(image) { shade = image.type === 'image/png' ? 255 : 0; },
    getImageData: () => ({ data: new Uint8Array(9 * 9 * 4).fill(shade) }) });
  t.mock.method(canvas, 'toBlob', (done, type, quality) =>
    done(type === 'image/png' ? null : new view.Blob([new Uint8Array(quality * 300000)], { type })));
  ok(await me.drop('p1', file('pier.png', bytes)));
  await me.settle();
  says('The page is almost full, so this photo lost detail you may notice. '
    + 'For a sharper one, take another picture off the page and choose it again.',
    'Added with less detail. Page almost full.');
});

for (const refused of [true, false]) {
  const why = refused ? 'the editor refused it' : 'the picture here changed while it was made ready';
  test(`the closed panel says to try again when ${why}`, async t => {
    const me = await story(t, EMPTY, { late: refused }), { editor } = me;
    const panel = view.document.querySelector('[data-slot=agility-block-inspector]');
    const draw = mountLineSaid({ editor, panel, closed: () => true, open() {} });
    const says = bar();
    if (refused) {
      await me.bring('chosen');
      await me.answer(true);
      // The editor error takes precedence until a step succeeds.
      ok(editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'New' } }));
      await me.answer();
    } else {
      const open = me.slow();
      await me.bring('chosen');
      ok(editor.apply({ op: 'patch-block', id: 'img', set: { src: '/other.png', alt: 'A pier' } }));
      await open();
    }
    await me.settle();
    draw();
    says(`The image was not added: ${why}. Choose it again.`, 'Not added. Try again.');
  });
}

function closedBar(editor) {
  const panel = view.document.querySelector('[data-slot=agility-block-inspector]');
  const draw = mountLineSaid({ editor, panel, closed: () => true, open() {} });
  const says = bar();
  return { panel, draw, says };
}

for (const refused of [true, false]) {
  const why = refused ? 'the editor refused it' : 'the picture here changed while it was made ready';
  test(`a pasted picture needs no file to choose again when ${why}`, async t => {
    const me = await story(t, EMPTY, { late: refused }), { editor } = me;
    const { panel, draw, says } = closedBar(editor);
    const opening = Promise.withResolvers(), finish = Promise.withResolvers();
    t.mock.method(view.Image.prototype, 'decode', () => { opening.resolve(); return finish.promise; });
    const paste = Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }), {
      clipboardData: { types: ['Files'], files: [file('image.png', PIXEL)], getData: () => '' },
    });
    view.document.activeElement.dispatchEvent(paste);
    ok(paste.defaultPrevented);
    await opening.promise;
    deepEqual(me.given, ['img']);
    const full = `The image was not added: ${why}. Choose it again.`;
    const told = new Promise(done => {
      const watch = new view.MutationObserver(() => {
        if (me.panel().includes(full)) { watch.disconnect(); done(); }
      });
      watch.observe(panel, { subtree: true, childList: true, attributes: true });
    });
    if (!refused) ok(editor.apply({ op: 'patch-block', id: 'img', set: { src: '/other.png', alt: 'A pier' } }));
    finish.resolve();
    if (refused) {
      await quiet();
      await me.answer(true, 0);
    }
    await told;
    if (refused) {
      // A successful step clears the editor error that covers the picture message.
      ok(editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'New' } }));
      await me.answer(false, 0);
    }
    await me.settle();
    draw();
    says(full, 'Not added. Try again.');
  });
}

for (const textFirst of [false, true]) test(`two files named scan, ${textFirst ? 'text' : 'bitmap'} first`, async t => {
  const me = await story(t, EMPTY, { more: [{ ...EMPTY, id: 'img2' }] }), { editor } = me;
  const { panel, draw, says } = closedBar(editor);
  const bitmap = new view.File(['P1\n1 1\n1\n'], 'scan', { type: 'image/x-portable-bitmap' });
  const text = new view.File(['Notes'], 'scan', { type: 'text/plain' });
  const full = '“scan” is not an image the page can show. ' + formats;
  async function choose(id, one) {
    editor.focusBlock(id);
    await quiet();
    equal(editor.selected[0], id);
    if (one) {
      const input = panel.querySelector('input[type=file]');
      input.files = [one];
      input.dispatchEvent(new view.Event('change', { bubbles: true }));
      await quiet();
    }
    ok(me.panel().includes(full), me.panel());
    draw();
    const messages = view.document.querySelectorAll('[data-slot=agility-said-line] p');
    const shown = [...messages].find(p => p.textContent === full && !p.closest('[hidden]'));
    ok(shown);
    ok(shown.scrollWidth <= shown.clientWidth);
    return shown.dataset.said;
  }
  const first = await choose('img', textFirst ? text : bitmap);
  const second = await choose('img2', textFirst ? bitmap : text);
  const back = await choose('img');
  const short = '“scan” can’t be added.';
  deepEqual([first, second, back], [short, short, short]);
  says(full, short);
});
