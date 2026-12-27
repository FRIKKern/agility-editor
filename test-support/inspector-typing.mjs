import assert from 'node:assert/strict';

// Count even requests still in flight when the draft is read back. The tab makes its real saves as usual.
export async function inspectorTyping({ evaluate, draft }, edit, canvas) {
  await evaluate(`(() => {
    const send = window.fetch;
    window.draftPuts = 0;
    window.fetch = (path, init) => {
      if (init?.method === 'PUT' && path === '/api/draft') window.draftPuts++;
      return send(path, init);
    };
  })()`);
  const undoOff = "document.querySelector('ui-button[aria-label=Undo]').hasAttribute('disabled')";
  return async (id, name, words, previous, next = async () => {}) => {
    const before = await draft();
    const stored = before.section.blocks.find(block => block.id === id)[name];
    if (previous !== undefined) assert.equal(stored, previous);
    assert.notEqual(stored, words);
    const history = await evaluate(`[window.draftPuts, ${undoOff}]`);
    await edit(name, words);
    await next();
    await evaluate('new Promise(done => requestAnimationFrame(done))');
    assert.equal(await canvas(id), words, 'the page shows the words in the field');
    assert.equal(await evaluate('document.activeElement.name'), name);
    assert.equal(await evaluate(`document.querySelector('bp-agility').section.blocks
      .find(block => block.id === ${JSON.stringify(id)})[${JSON.stringify(name)}]`), stored);
    const after = await draft();
    assert.equal(after.section.blocks.find(block => block.id === id)[name], stored);
    assert.equal(after.rev, before.rev);
    assert.deepEqual(await evaluate(`[window.draftPuts, ${undoOff}]`), history, 'no save sent or new Undo');
  };
}
