import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { readDraftBody } from '../scripts/lib/draft.mjs';
import { readStoredSection } from '../src/model/migrate-section.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

// Keep the server's revision and words. Only this reply has a gap the editor can't draw.
function unreadable(p, method) {
  let reply;
  fetch.mock.mockImplementation(async (...args) => {
    const response = await p.s.fetch(...args);
    if ((args[1]?.method ?? 'GET') !== method) return response;
    equal(response.status, 200);
    const page = await response.json();
    page.section.layout.grid.gap = 'token:gap.xl';
    fetch.mock.mockImplementation(p.s.fetch);
    reply = page;
    return Response.json(page);
  });
  return () => {
    equal(reply.rev, p.s.page.rev);
    equal(readDraftBody(reply, []).error, undefined);
    match(readStoredSection(reply.section).fault, /token:gap.xl/);
  };
}

async function change(t, undo, failed = false, form = false) {
  const p = await ownPage(t);
  await p.write('h1', ' mine');
  await p.s.settle();
  if (undo) {
    await p.reset();
    await p.s.settle();
  }
  if (failed) {
    await p.write('p1', ' waiting');
    await p.s.answer('before');
    match(p.line(), /tries again by itself/);
  }
  if (form) {
    p.editor.focusBlock('p1');
    await settled();
    p.document.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]').click();
    await settled();
    equal(p.at().getAttribute('aria-label'), 'Paragraph text');
    await p.type(' FORM');
  }
  const before = [p.editor.rev, p.editor.section];
  const rev = p.s.page.rev;
  const check = unreadable(p, undo ? 'PUT' : 'POST');
  if (undo) {
    ok(await p.press(p.undoButton()));
    if (failed || form) await p.say('undo');
  } else await p.reset();
  await p.s.settle();
  equal(p.s.asked.at(-1), undo ? 'PUT /api/draft' : 'POST /api/reset');
  deepEqual(p.stored(), [undo ? 'Draft mine' : 'Draft', 'Another paragraph']);
  equal(p.s.page.rev, String(Number(rev) + 1));
  check();
  return { p, before };
}

for (const undo of [true, false]) {
  const name = undo ? 'Undo reset' : 'Reset';
  test(`${name}: writing on cannot overwrite the page the editor could not read`, async t => {
    const { p, before } = await change(t, undo);
    const stored = structuredClone(p.s.page), count = p.s.asked.length;
    const line = p.line(), shown = [p.editor.rev, p.editor.section];
    await p.write('p1', ' more');
    await p.s.settle();
    equal(p.words()[1], 'Another paragraph more');
    deepEqual(p.stored(), stored.section.blocks.map(b => b.text), line);
    deepEqual(p.s.page, stored);
    equal(p.s.asked.length, count);
    deepEqual(shown, before);
    ok(line.includes(name) && !line.includes('Reset undone'), line);
    ok(!line.includes('changed somewhere else'), line);
    match(line, /can’t read.*Load the newer version/);
    equal(p.editor.getAttribute('draft-unsaved'), 'conflict');
    ok(p.byId('reset').hasAttribute('disabled'));
    ok(p.byId('retry-save').hidden);
  });

  test(`${name}: no pending or manual retry, even after a failed Load`, async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
    const { p, before } = await change(t, undo, true);
    const count = p.s.asked.length;
    p.byId('retry-save').dispatchEvent(new Event('action'));
    t.mock.timers.tick(60000);
    await p.s.settle();
    equal(p.s.asked.length, count);
    ok(await p.press(p.byId('load-newer')), p.line());
    const check = unreadable(p, 'GET');
    await p.say('load');
    await p.s.settle();
    check();
    match(p.line(), /Could not load the newer version/);
    deepEqual([p.editor.rev, p.editor.section], before);
    await p.write('p1', ' more');
    await p.s.settle();
    equal(p.words()[1], 'Another paragraph waiting more');
    deepEqual(p.s.asked.slice(count), ['GET /api/draft']);
  });

  test(`${name}: copy the words and load a readable version before saving again`, async t => {
    const { p } = await change(t, undo, false, true);
    const sent = p.s.asked.length;
    let copied;
    Object.defineProperty(p.document.defaultView.navigator, 'clipboard', {
      configurable: true, value: { writeText: async text => { copied = text; } },
    });
    ok(p.asks());
    ok(await p.press(p.byId('copy-edit')));
    match(copied, /Another paragraph FORM/);
    match(copied, undo ? /Before Reset:\nDraft mine/ : /Draft mine/);
    ok(await p.press(p.byId('load-newer')));
    match(p.question(), /words.*Copy my edit/);
    await p.say('load');
    await p.s.settle();
    deepEqual(p.s.asked.slice(sent), ['GET /api/draft']);
    deepEqual([p.editor.rev, p.editor.section], [p.s.page.rev, p.s.page.section]);
    equal(p.editor.hasAttribute('draft-unsaved'), false);
    equal(p.asks(), false);
    await p.write('p1', ' after');
    await p.s.settle();
    deepEqual(p.stored(), [undo ? 'Draft mine' : 'Draft', 'Another paragraph after']);
  });
}

for (const undo of [true, false]) test(`the words can still be selected after ${undo ? 'Undo reset' : 'Reset'} if the clipboard refuses`, async t => {
  const { p } = await change(t, undo);
  Object.defineProperty(p.document.defaultView.navigator, 'clipboard', { configurable: true, value: undefined });
  ok(await p.press(p.byId('copy-edit')));
  const box = p.document.querySelector('textarea[aria-label="Words to copy"]');
  ok(box.readOnly);
  match(box.value, undo ? /Before Reset:\nDraft mine/ : /^Draft mine/);
});

test('a readable empty page still comes back on Undo reset and goes on Redo', async t => {
  const start = initialPage().sections[0], empty = structuredClone(start);
  empty.blocks = [];
  for (const frame of Object.values(empty.layout.frames)) frame.places = {};
  equal(readDraftBody({ section: empty }, []).error, undefined);
  const p = await ownPage(t, start, { section: empty, start: false });
  deepEqual(p.editor.section, empty);
  await p.reset();
  await p.s.settle();
  deepEqual(p.editor.section, start);
  ok(await p.press(p.undoButton()));
  await p.s.settle();
  deepEqual(p.editor.section, empty);
  deepEqual(p.s.page.section, empty);
  match(p.line(), /Reset undone/);
  await p.pressBar('Redo');
  await p.s.settle();
  deepEqual(p.editor.section, start);
  deepEqual(p.s.page.section, start);
});
