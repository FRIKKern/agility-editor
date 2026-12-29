// How the browser came to Agility's own page decides whether kept Undo steps can come back: a reload and Back keep
// them, and a page opened anew throws them out, because whoever opens it needn't be the one who wrote here before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, openEditor, until } from '../test-support/dev-editor-tab.mjs';

test('a reload and Back keep Undo, and a page opened anew keeps nothing of what was written', {
  timeout: 90000,
}, async (t) => {
  const { evaluate, send, ready, draft } = await openEditor(t, 1440, 'light');
  const steps = () => evaluate(`document.querySelectorAll('[data-slot=agility-history-panel] li').length`);
  const kept = () => evaluate(`Object.keys(sessionStorage).filter((key) => /history/.test(key))
    .map((key) => sessionStorage.getItem(key)).join()`);
  const heading = async () => (await draft()).section.blocks[0].heading;
  /** Does what leaves this page, and waits for the next one. @param {() => Promise<unknown>} go */
  const leave = async (go) => {
    const before = await evaluate('performance.timeOrigin');
    // The page can be gone before the browser has answered the step that leaves it.
    await go().catch((error) => { if (!/navigated or closed/.test(error.message)) throw error; });
    await until(() => evaluate(`document.readyState === 'complete' && performance.timeOrigin !== ${before}`)
      .catch(() => false), 'the next page');
  };
  const came = () => evaluate(`performance.getEntriesByType('navigation')[0].type`);
  for (const [i, words] of ['Secret one', 'Secret two'].entries()) {
    const op = JSON.stringify({ op: 'patch-block', id: 'h1', set: { heading: words } });
    assert.equal(await evaluate(`${EDITOR}.apply(${op})`), true);
    await until(async () => await heading() === words && await steps() === i + 1
      && await evaluate(`${EDITOR}.readOnly === false`), 'the save');
  }

  await leave(() => send('Page.reload'));
  await ready();
  assert.equal(await came(), 'reload');
  assert.equal(await steps(), 2, 'a reload keeps the steps');

  await leave(() => evaluate(`void (location.href = '/live')`));
  await leave(() => evaluate('void history.back()'));
  await ready();
  t.diagnostic(`Back gives ${await came()}`);
  assert.equal(await steps(), 2, 'Back keeps the steps');
  assert.match(await kept(), /Secret one/);

  await leave(() => evaluate(`void (location.href = '/live')`));
  await leave(() => evaluate(`void (location.href = '/')`));
  await ready();
  assert.equal(await came(), 'navigate');
  assert.equal(await kept(), '', 'the browser keeps none of the words');
  assert.equal(await steps(), 0);
  assert.equal(await evaluate(`${EDITOR}.undo() || ${EDITOR}.redo()`), false);
  assert.equal(await evaluate(`document.querySelector('#reset-status').textContent`), '', 'and nothing is said of it');
  assert.equal(await heading(), 'Secret two', 'the page is as it was');
});
