import { equal, match, notEqual } from 'node:assert/strict';
import test from 'node:test';
import { edited, EMPTY, startsOver } from '../test-support/own-page-undo.mjs';

for (const undo of [true, false]) {
  const name = undo ? 'Undo reset' : 'Reset';
  test(`reload after an unreadable ${name} reply does not blame another tab`, async t => {
    const tab = await edited(t);
    if (undo) {
      tab.reset();
      await tab.saved('4');
      tab.edit('Four');
      await tab.saved('5');
    }
    notEqual(tab.kept(), EMPTY);
    const send = globalThis.fetch;
    const proxy = t.mock.method(globalThis, 'fetch', async (...args) => {
      const response = await send(...args);
      if (!args[1]?.method) return response;
      const page = await response.json();
      page.section.layout.grid.gap = 'token:gap.xl';
      return Response.json(page);
    });
    if (undo) tab.undoReset(); else tab.reset();
    await tab.says(/can’t read|Reset undone|The page is/);
    proxy.mock.restore();
    equal((await tab.draft()).rev, undo ? '6' : '4');
    const { error } = tab.state();
    await tab.reload();
    await startsOver(tab, { heading: undo ? 'Two' : 'Welcome' });
    match(error, /can’t read/);
  });
}
