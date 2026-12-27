// A second writer saves the News edition. The first tab then edits its stale Welcome draft.
// Hold one save to expose the locked controls, fail it once, and let Retry hit the real revision fence.
import { equal, match, ok } from 'node:assert/strict';
import { EDITOR, keyboard, SHIFT, until } from '../../test-support/dev-editor-tab.mjs';
import { current, exercise, painted, visit } from './m3-actions.mjs';
import { operated, register } from './m3-inventory.mjs';
import { plantInk } from './m3-paint.mjs';
import { newsPage } from './m3-accessibility.mjs';

const notice = "document.querySelector('#draft-error')";
const status = notice + '.textContent';
const load = 'Load the newer version';

async function button(tab, row, name) {
  const node = await current(tab);
  equal(node.role.value, 'button');
  equal(node.name.value, name);
  register(row, [node]);
  await visit(tab, row);
  return node;
}

/** The message, and what is off beside it: with something wrong the author has to read both (docs/decisions/0015). */
async function toRead(tab, row, when) {
  const { notice: said, disabledText: off } = await painted(tab, row);
  ok(off >= 7, `what is off after ${when} is to be read: ${off} below 7:1`);
  return said;
}

async function saveAndRetry(tab, row) {
  const { evaluate } = tab;
  const { press } = keyboard(tab);
  // From the save that fails until Retry save, a read of the draft gets no answer. The page's own try reads first
  // (src/chrome/save-again.js), so it can't meet the conflict before Retry save does, however slow the machine is.
  ok(await evaluate(`(() => {
    const send = window.fetch;
    let failed = false;
    window.fetch = async (path, init) => {
      if (path !== '/api/draft') return send(path, init);
      if (init?.method !== 'PUT') return failed ? new Promise(() => {}) : send(path, init);
      if (failed) {
        window.fetch = send;
        return send(path, init);
      }
      failed = true;
      await new Promise(done => { window.failSave = done; });
      throw new TypeError('Failed to fetch');
    };
    return ${EDITOR}.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Typed here' } });
  })()`));
  await until(() => evaluate(`!!window.failSave && ${EDITOR}.readOnly && ${status} === 'Saving…'
    && document.querySelector('#check').hasAttribute('disabled')`), 'save lock');
  const busy = await painted(tab, row);
  ok(busy.notice && busy.disabledText, 'Saving and disabled labels');
  row.saving = busy.notice;
  row.locked = busy.disabledText;
  await plantInk(tab, notice, /Saving…: [0-9.]+ below 7:1/);
  await plantInk(tab, "document.querySelector('#check button')", /Check page: [0-9.]+ below 7:1/,
    'var(--ui-background)');
  // Words alone, and off: they may stand at 4.5:1 while it saves, and no lower (docs/decisions/0015). In little room
  // Publish request isn't there before the check has passed.
  const publish = "document.querySelector('[data-slot=agility-publish] [data-slot=button]')";
  if (await evaluate(`${publish}.checkVisibility()`)) {
    await plantInk(tab, publish, /Publish request: [0-9.]+ below 4\.5:1/, 'var(--ui-background)');
  }
  await evaluate('window.failSave()');
  await until(() => evaluate(`!${EDITOR}.readOnly && ${status}.startsWith('Draft not saved.')
    && !document.querySelector('#retry-save').hidden`), 'Retry save');
  row.retry = await toRead(tab, row, 'a failed save');
  ok(row.retry, 'Retry notice');
  await plantInk(tab, notice, /Draft not saved.*below 7:1/);
  await evaluate(notice + '.focus()');
  await press('Tab');
  const retry = await button(tab, row, 'Retry save');
  await press('Enter');
  await until(() => evaluate(`${EDITOR}.getAttribute('draft-unsaved') === 'conflict'
    && document.activeElement.id === 'draft-error' && !${EDITOR}.readOnly`), 'stale save refused');
  operated(row, retry);
  match(await evaluate(status), /page changed somewhere else/);
  row.refused = await toRead(tab, row, 'a conflict');
  ok(row.refused, 'Conflict notice');
  await plantInk(tab, notice, /page changed somewhere else.*below 7:1/);
}

async function warning(tab, row, rev, scheme) {
  const { evaluate } = tab;
  const { press } = keyboard(tab);
  await press('Tab');
  const trigger = await button(tab, row, load);
  await press('Tab');
  const copy = await button(tab, row, 'Copy my edit');
  await exercise(tab, row, copy);
  operated(row, copy);
  await press('Tab', SHIFT);
  equal((await current(tab)).backendDOMNodeId, trigger.backendDOMNodeId);
  await press('Enter');
  await until(() => evaluate("!!document.activeElement.closest('ui-dialog-close')"), 'conflict dialog');
  operated(row, trigger);
  const dialog = "document.activeElement.closest('[data-slot=dialog-content]')";
  const description = dialog + ".querySelector('[data-slot=dialog-description]')";
  match(await evaluate(description + '.innerText.trim()'), /^Your unsaved edit will be lost\./);
  row.warning = (await painted(tab, row)).description;
  ok(row.warning, 'conflict description has no visible text');
  // The old muted colour fails on light. It just clears 7:1 on dark.
  if (scheme === 'light') {
    await plantInk(tab, description, /Your unsaved edit will be lost.*below 7:1/, 'var(--ui-muted-foreground)');
  }
  const cancel = await button(tab, row, 'Cancel');
  await press('Tab');
  const confirm = await button(tab, row, load);
  await press('Tab', SHIFT);
  equal((await current(tab)).backendDOMNodeId, cancel.backendDOMNodeId);
  await press('Enter');
  operated(row, cancel);
  await until(async () => (await current(tab)).backendDOMNodeId === trigger.backendDOMNodeId, 'cancel Load');
  equal(await evaluate(EDITOR + '.section.blocks[0].heading'), 'Typed here');
  await press('Enter');
  await until(() => evaluate("!!document.activeElement.closest('ui-dialog-close')"), 'reopen Load');
  await press('Tab');
  equal((await current(tab)).backendDOMNodeId, confirm.backendDOMNodeId);
  await press('Enter');
  operated(row, confirm);
  await until(() => evaluate(`${EDITOR}.rev === ${JSON.stringify(rev)} && !${EDITOR}.readOnly
    && !${EDITOR}.hasAttribute('draft-unsaved')`), 'loaded newer revision');
}

// Record the newer edition separately so the original reader and editor still refer to the same revision.
export async function conflict(tab, row, origin, width, scheme, reader) {
  const draft = origin + '/api/draft';
  const section = newsPage();
  const before = await tab.evaluate(EDITOR + '.rev');
  const saved = await fetch(draft, { method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ section, fields: [], rev: before }) });
  equal(saved.status, 200);
  const { rev } = await saved.json();
  ok(rev && rev !== before);
  equal(await tab.evaluate(EDITOR + '.rev'), before);
  await saveAndRetry(tab, row);
  await warning(tab, row, rev, scheme);

  const live = origin + '/live?rev=' + encodeURIComponent(rev);
  equal((await fetch(live)).headers.get('etag'), '"' + rev + '"');
  const result = await reader(tab, live, section.blocks, width, scheme);
  const news = "document.querySelector('main[data-live] [data-slot=agility-eyebrow]')";
  equal(await tab.evaluate(news + '.textContent'), 'News');
  ok(await tab.evaluate(`${news}.getBoundingClientRect().bottom <=
    document.querySelector('main[data-live] h1').getBoundingClientRect().top`), 'News above the heading');
  ok(result.eyebrow, 'no News contrast reading');
  if (scheme === 'light') {
    await plantInk(tab, news, /News: [0-9.]+ below 7:1/, 'var(--ui-muted-foreground)', 'main[data-live]');
  }
  return { blocks: section.blocks.map(b => b.id), ...result };
}
