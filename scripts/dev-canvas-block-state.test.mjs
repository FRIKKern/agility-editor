// A canvas block says what it is and whether it is selected: its type, then its words, as its name ("Callout: …"),
// "block" in place of "group", and its place and selection in its description ("2 of 4, selected with 1 other"). A
// selection of more than one block is counted in a polite status. Read from Chrome's accessibility tree.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { keyboard, openEditor, SHIFT, until } from '../test-support/dev-editor-tab.mjs';

const CAPTURES = process.env.AGILITY_BLOCK_STATE_CAPTURES;
const BLOCK = 'bp-agility [data-slot=agility-canvas] > [data-slot=agility-block]';
const COUNT = 'bp-agility > [data-slot=agility-count]';
const TITLE = 'Shapes snap to the grid';

/** The start page with its paragraph made a callout. */
const withCallout = (/** @type {any} */ section) => {
  section.blocks[1] = { type: 'callout', id: 'p1', title: TITLE, text: 'Move one to see.' };
};

/** @typedef {{ name: string, roledescription: string, description: string, focused: boolean,
 *   selected: boolean | undefined }} Said */

/** Each block's node in the full accessibility tree, by block id.
 * @param {Awaited<ReturnType<typeof openEditor>>} tab @returns {Promise<Record<string, Said & { role: string }>>} */
async function blocksInTree(tab) {
  const { nodes } = await tab.send('Accessibility.getFullAXTree');
  const ids = await tab.evaluate(`[...document.querySelectorAll(${JSON.stringify(BLOCK)})]
    .map((node) => node.dataset.blockId)`);
  const { root } = await tab.send('DOM.getDocument', { depth: 0 });
  /** @type {Record<string, any>} */ const out = {};
  for (const id of ids) {
    const { nodeId } = await tab.send('DOM.querySelector', { nodeId: root.nodeId, selector: `[data-block-id=${id}]` });
    const { node: { backendNodeId } } = await tab.send('DOM.describeNode', { nodeId });
    const ax = nodes.find((n) => n.backendDOMNodeId === backendNodeId && !n.ignored);
    const prop = (/** @type {string} */ name) => ax?.properties?.find((p) => p.name === name)?.value.value;
    out[id] = { role: ax?.role?.value, name: ax?.name?.value, roledescription: prop('roledescription'),
      description: ax?.description?.value, focused: prop('focused') === true, selected: prop('selected') };
  }
  return out;
}

/** What a screen reader says when focus lands on a block: name, type, then place and state. @param {Said} s */
const spoken = (s) => [s.name, s.roledescription, s.description].filter(Boolean).join(', ');

for (const width of [390, 1280]) {
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    test(`blocks say their type and selection at ${width} px in ${scheme} mode`, { timeout: 105000 }, async (t) => {
      const tab = await openEditor(t, width, scheme, withCallout, CAPTURES);
      const { press } = keyboard(tab);
      await tab.send('Accessibility.enable');
      const tag = `${width}-${scheme}`;
      /** @type {string[]} */ const journey = [];
      const focused = async () => {
        const tree = await blocksInTree(tab);
        const [id, said] = Object.entries(tree).find(([, s]) => s.focused) ?? assert.fail('no block has focus');
        return { id, said, tree };
      };
      /** Presses `key` and checks what the focused block says. */
      const stop = async (/** @type {string} */ key, /** @type {string} */ id, /** @type {Partial<Said>} */ want) => {
        await press(key);
        const now = await focused();
        assert.equal(now.id, id, `${key} focuses ${id}`);
        for (const [field, value] of Object.entries(want)) {
          assert.ok(String(now.said[field]).startsWith(String(value)), `${tag} ${id} ${field}: ${now.said[field]}`);
        }
        journey.push(`| ${key} | ${id} | ${spoken(now.said)} |`);
        return now;
      };

      for (let i = 0; i < 40 && !(await tab.evaluate('!!document.activeElement?.dataset?.blockId')); i++) {
        await press('Tab');
      }
      const first = await focused();
      assert.equal(first.id, 'h1', 'Tab enters the canvas on the first block');
      journey.push(`| Tab… | h1 | ${spoken(first.said)} |`);
      assert.deepEqual(first.said, { role: 'group', name: 'Heading: Welcome', roledescription: 'block',
        description: '1 of 4, selected', focused: true, selected: first.said.selected });

      const callout = await stop('ArrowDown', 'p1',
        { name: `Callout: ${TITLE}`, roledescription: 'block', description: '2 of 4, selected' });
      assert.equal(callout.said.description, '2 of 4, selected');
      assert.equal(callout.tree.h1.description, '1 of 4', 'a block left behind is no longer said as selected');
      await tab.shot('focus-callout');
      const image = { name: 'Image: A triangle centered on a plain background.', roledescription: 'block',
        description: '3 of 4, selected' };
      await stop('ArrowDown', 'img', image);
      await stop('ArrowDown', 'a1', { name: 'Action: ', roledescription: 'block', description: '4 of 4, selected' });
      await stop('Home', 'h1', { name: 'Heading: Welcome', roledescription: 'block', description: '1 of 4, selected' });
      assert.equal(await tab.evaluate(`document.querySelector(${JSON.stringify(COUNT)})?.textContent ?? ''`), '',
        'moving focus selects one block and says no count');

      /** Shift-clicks a block, the multi-select gesture. @param {string} id */
      const shiftClick = async (id) => {
        const box = await tab.evaluate(`(() => { const r = document.querySelector('[data-block-id=${id}]')
          .getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 12) }; })()`);
        for (const type of ['mousePressed', 'mouseReleased']) {
          await tab.send('Input.dispatchMouseEvent', { type, ...box, button: 'left', clickCount: 1, modifiers: SHIFT });
        }
      };
      const count = () => tab.evaluate(`document.querySelector(${JSON.stringify(COUNT)})?.textContent`);
      await tab.evaluate(`document.querySelector('[data-block-id=img]').scrollIntoView({ block: 'center' })`);
      await shiftClick('img');
      await until(async () => (await count()) === '2 blocks selected', 'the count of two');
      const multi = await blocksInTree(tab);
      assert.equal(multi.h1.description, '1 of 4, selected with 1 other');
      assert.equal(multi.img.description, '3 of 4, selected with 1 other');
      assert.equal(multi.p1.description, '2 of 4');
      const { nodes } = await tab.send('Accessibility.getFullAXTree');
      const { root } = await tab.send('DOM.getDocument', { depth: 0 });
      const { nodeId } = await tab.send('DOM.querySelector', { nodeId: root.nodeId, selector: COUNT });
      const { node: { backendNodeId } } = await tab.send('DOM.describeNode', { nodeId });
      const status = nodes.find((n) => n.backendDOMNodeId === backendNodeId && !n.ignored);
      const live = status?.properties?.find((/** @type {any} */ p) => p.name === 'live')?.value.value;
      const words = nodes.filter((n) => n.parentId === status?.nodeId).map((n) => n.name?.value).join('');
      assert.deepEqual([status?.role?.value, live, words], ['status', 'polite', '2 blocks selected']);
      journey.push(`| Shift+click | img | ${spoken(multi.h1)}; status: 2 blocks selected |`);
      await tab.shot('multi-select');
      await shiftClick('img');
      await until(async () => (await count()) === '1 block selected', 'the count back to one');
      const single = await blocksInTree(tab);
      journey.push(`| Shift+click | img | ${spoken(single.h1)}; status: 1 block selected |`);
      assert.equal(single.h1.description, '1 of 4, selected');

      if (CAPTURES) {
        await mkdir(CAPTURES, { recursive: true });
        await writeFile(join(CAPTURES, `ax-${tag}.json`), `${JSON.stringify({
          single: first.tree, callout: callout.tree, multi, statusNode: status, afterToggle: single }, null, 2)}\n`);
        const head = '| Key | Focus | Said |\n|---|---|---|';
        await writeFile(join(CAPTURES, `journey-${tag}.md`), `${head}\n${journey.join('\n')}\n`);
      }
      t.diagnostic(`${tag}: ${journey.join(' / ')}`);
    });
  }
}
