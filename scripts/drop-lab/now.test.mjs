// Which events Chrome sends when a dragged file is taken away again.
import { test } from 'node:test';
import { dragger } from '../../test-support/drag-file.mjs';
import { openPhotoTab } from '../../test-support/photo-tab.mjs';

test('leaving', { timeout: 60000 }, async (t) => {
  const tab = await openPhotoTab(t), { over, leave } = await dragger(t, tab);
  await tab.evaluate(`window.seen = []; for (const type of ['dragenter', 'dragover', 'dragleave', 'dragend', 'dragexit'])
    window.addEventListener(type, (event) => window.seen.push([type, event.target?.nodeName, String(event.relatedTarget),
      event.clientX]));`);
  await over([['a.jpg', Buffer.from('x')]], '[data-block-id=img]');
  await leave();
  console.log('SEEN', JSON.stringify(await tab.evaluate('window.seen')));
});
