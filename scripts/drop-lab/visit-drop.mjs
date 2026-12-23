// Pictures of the line under a held photo, and of the photo once it has landed. Not a test of right or wrong.
import { mkdir, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { EDITOR, until } from '../../test-support/dev-editor-tab.mjs';
import { block, dragger } from '../../test-support/drag-file.mjs';
import { drawPhotos } from '../../test-support/photo-files.mjs';
import { openPhotoTab } from '../../test-support/photo-tab.mjs';
import { instantiateTemplate } from '../../src/core/block-templates.js';

const WORDS = 'The market opens at eight, and the first strawberries are gone by nine.';
function columns(section) {
  const { wide, compact } = section.layout.frames, spans = [[5, 9], [11, 15], [17, 21]];
  section.layout.article = true;
  section.blocks = spans.flatMap((_, i) => [{ id: `h${i}`, type: 'heading', level: 2, heading: `Column ${i + 1}` },
    { id: `t${i}`, type: 'paragraph', text: WORDS }]);
  wide.places = Object.fromEntries(spans.flatMap(([a, b], i) => [[`h${i}`, { area: [1, a, 2, b] }], [`t${i}`, { area: [2, a, 3, b] }]]));
  compact.places = Object.fromEntries(section.blocks.map(({ id }, i) => [id, { area: [i + 1, 1, i + 2, 9] }]));
  return 'h2';
}
function layout(section) {
  section.layout.article = false;
  const made = instantiateTemplate('split-feature', { section, doc: {}, schema: { type: 'page', fields: [] } });
  Object.assign(section, made.state.section);
  return made.blockIds.at(-1);
}
await mkdir('lab-out', { recursive: true });
for (const [name, edit, width] of [['columns', columns, 1440], ['split', layout, 1440], ['columns', columns, 390]]) {
  test(`${name} ${width}`, { timeout: 120000 }, async (t) => {
    let at = '';
    const tab = await openPhotoTab(t, (section) => { at = edit(section); }, width), { evaluate, send } = tab, { over, drop } = await dragger(t, tab);
    const [photo] = await drawPhotos(tab.port, [{ type: 'image/jpeg', quality: 0.9, width: 1600, height: 1200, seed: 92 }]);
    const shot = async (what) => {
      await evaluate('new Promise((d) => requestAnimationFrame(() => requestAnimationFrame(() => d(1))))');
      const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
      await writeFile(`lab-out/drop-${name}-${width}-${what}.jpg`, Buffer.from(data, 'base64'));
    };
    await over([['a.jpg', photo]], block(at), 0.5, 0.5);
    await shot('line');
    await drop();
    await until(() => evaluate(`${EDITOR}.section.blocks.some(({ src }) => /^data:image.jpeg/.test(src))`), 'the photo', 30000);
    await until(() => evaluate(`${EDITOR}.readOnly === false`), 'the save');
    await evaluate(`document.querySelector('[data-block-id="${at}"]').scrollIntoView({ block: 'start' }); scrollBy(0, -80)`);
    await shot('landed');
  });
}
