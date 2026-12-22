// What Chrome does today with a picture file dragged from the desktop, dropped in six places, and with a pasted one.
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { EDITOR, openEditor } from '../../test-support/dev-editor-tab.mjs';
import { drawPhotos } from '../../test-support/photo-files.mjs';

const PLACES = {
  'on a picture': ['[data-block-id=img]', 0.5, 0.5], 'on text': ['[data-block-id=p1]', 0.5, 0.5],
  'beside a picture': ['[data-block-id=img]', -0.1, 0.5], 'on the panel': ['.inspector', 0.3, 0.3],
  'on the address field': ['[data-slot=agility-block-inspector] [name=src]', 0.5, 0.5],
  'on the top bar': ['.top nav', 0.9, 0.5], 'on an open text box': ['[data-slot=agility-text]', 0.5, 0.5],
};
for (const [place, [selector, x, y]] of Object.entries(PLACES)) {
  test(`dropped ${place}`, { timeout: 60000 }, async (t) => {
    const tab = await openEditor(t, 1440, 'light', undefined, 'lab-out'), { evaluate, send } = tab;
    const [photo] = await drawPhotos(tab.port, [{ type: 'image/jpeg', quality: 0.8, width: 600, height: 400, seed: 1 }]);
    await mkdir('lab-out', { recursive: true });
    await writeFile('lab-out/market.jpg', photo);
    await evaluate(`${EDITOR}.focusBlock('img')`);
    if (place.includes('open text')) {
      await evaluate(`${EDITOR}.focusBlock('h1')`);
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13,
        text: '\r' });
      await setTimeout(300);
    }
    await evaluate(`window.alive = true; window.seen = []; for (const type of ['dragenter', 'dragover', 'drop'])
      window.addEventListener(type, (event) => window.seen.push(type + ' ' + [...event.dataTransfer.types]));`);
    const point = await evaluate(`(() => { const node = document.querySelector(${JSON.stringify(selector)});
      node.scrollIntoView({ block: 'center' }); const box = node.getBoundingClientRect();
      return { x: Math.max(4, box.left + box.width * ${x}), y: box.top + box.height * ${y} }; })()`);
    const data = { items: [], files: [resolve('lab-out/market.jpg')], dragOperationsMask: 1 };
    for (const type of ['dragEnter', 'dragOver', 'dragOver', 'drop']) {
      await send('Input.dispatchDragEvent', { type, ...point, data }).catch((error) => console.log(type, error.message));
      await setTimeout(100);
    }
    await setTimeout(1500);
    const { targetInfos } = await send('Target.getTargets');
    const now = await evaluate('({ url: location.href.slice(0, 60), alive: window.alive === true, seen: window.seen, '
      + `src: ${EDITOR}?.section?.blocks.find(({ id }) => id === 'img')?.src, `
      + `box: document.querySelector('[data-slot=agility-text]')?.value })`).catch((error) => error.message);
    console.log(`NOW ${place}: ${JSON.stringify(now)} pages ${JSON.stringify(targetInfos.filter(({ type }) =>
      type === 'page').map(({ url }) => url.slice(0, 50)))}`);
  });
}
