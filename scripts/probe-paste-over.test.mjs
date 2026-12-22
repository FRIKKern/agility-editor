// LAB ONLY: what becomes of chosen words when the page is left and come back to before a paste.
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { copyElsewhere, pasteKey } from '../test-support/other-window.mjs';
import { PAGES } from '../test-support/pasted-pages.mjs';
import { writing } from '../test-support/rich-writing.mjs';

const BOX = `(window.alone ?? document.querySelector('bp-agility bp-paper-canvas'))`;
const SNAP = `(() => { const box = ${BOX}, s = getSelection(), e = box?._editor;
  const name = (n) => n?.nodeType === 3 ? '#' + n.data.slice(0, 12) : n?.className || n?.localName;
  return JSON.stringify([document.hasFocus(), document.visibilityState, name(document.activeElement),
    name(s.anchorNode), s.anchorOffset, name(s.focusNode), s.focusOffset, e?.state.selection.toJSON()]); })()`;
const CTRL = 2, SHIFT = 8;
const choices = {
  'Ctrl+A': (press) => press('a', CTRL),
  'Shift+Home': async (press) => { await press('End'); await press('Home', SHIFT); },
  'a middle part': async (press) => { await press('End'); for (let i = 0; i < 4; i++) await press('ArrowLeft');
    for (let i = 0; i < 5; i++) await press('ArrowLeft', SHIFT); },
};
for (const alone of [false, true]) for (const [choice, choose] of Object.entries(choices))
  for (const visit of ['none', 'tab']) for (const [from, clip] of Object.entries({ ...PAGES,
    'plain text': { text: PAGES.Word.text }, 'two blocks': { text: 'x\n\ny' } })) for (const fresh of [true, false])
    test(`${alone ? 'alone' : 'agility'} / ${choice} / ${visit} / ${from} / ${fresh ? 'as opened' : 'typed'}`, { timeout: 60000 }, async (t) => {
      const page = await writing(t, 1440, 'light', 'Old words in one line'), { evaluate, send } = page;
      const { press } = keyboard(page);
      await page.loaded();
      const url = new URL('/live', await evaluate('location.href')).href;
      if (visit === 'none') await copyElsewhere(page, url, clip);
      if (alone) {
        await evaluate(`(() => { const div = document.createElement('div');
          div.style.cssText = 'position:fixed;inset:100px;z-index:99;background:white';
          const box = window.alone = document.createElement('bp-paper-canvas');
          for (const part of ['helpers', 'mention-trigger', 'link-preview']) box.setAttribute(part, 'off');
          box.blocks = [{ id: 'x', type: 'paragraph', content: [{ type: 'text', value: 'Old words in one line' }] }];
          document.body.append(div); div.append(box); box.focusSelection(); })()`);
      } else await page.open(3);
      await sleep(300);
      if (!fresh) { await press('a', CTRL); for (const c of 'Old words typed here') await press(c); }
      await sleep(100);
      await choose(press);
      await sleep(200);
      await evaluate(`(() => { window.trace = []; const at = (what) => window.trace.push(what + ' ' + ${SNAP});
        at('chosen');
        for (const type of ['blur', 'focus']) window.addEventListener(type, (ev) =>
          at(type + (ev.target === window ? ' window' : ' ' + (ev.target.className || ev.target.localName))), true);
        for (const type of ['visibilitychange', 'selectionchange', 'focusout', 'focusin', 'keydown', 'paste'])
          document.addEventListener(type, () => at(type), true); })()`);
      if (visit !== 'none') await copyElsewhere(page, url, clip, visit);
      await pasteKey(press);
      await evaluate(`window.trace.push('end ' + ${SNAP})`);
      const words = await evaluate(`${BOX}?.querySelector('.ProseMirror').innerText ?? 'no box'`);
      t.diagnostic(`WORDS ${JSON.stringify(words)}`);
      for (const line of await evaluate('window.trace')) t.diagnostic(line);
      await send('Page.bringToFront');
    });
