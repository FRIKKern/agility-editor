// A screen reader hears a canvas block's type before its words, and hears the type once. Chrome speaks a focused
// group as its name, its role description, then its description, so the name leads with the type ("Heading: …"), the
// role description is the plain word "block", and the description keeps the place and selection ("1 of 4,
// selected"). Long words are cut to 48 graphemes. Read from Chrome's full accessibility tree at every keyboard stop.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { keyboard, openEditor } from '../test-support/dev-editor-tab.mjs';

const CAPTURES = process.env.AGILITY_TYPE_FIRST_CAPTURES;
const BLOCK = 'bp-agility [data-slot=agility-canvas] > [data-slot=agility-block]';
const CUT = 'Start with a shape. See how it fits on a wide…';
const ALT = 'A triangle centered on a plain background.';
/** What each block of the start page is named, type first. */
const NAMES = {
  h1: 'Heading: Welcome', p1: `Paragraph: ${CUT}`, img: `Image: ${ALT}`, a1: 'Action: Return to the top',
};
const TYPES = { h1: 'Heading', p1: 'Paragraph', img: 'Image', a1: 'Action' };

/** Every block's node in the full accessibility tree, as Chrome reports it, by block id.
 * @param {Awaited<ReturnType<typeof openEditor>>} tab @returns {Promise<Record<string, any>>} */
async function blockNodes(tab) {
  const { nodes } = await tab.send('Accessibility.getFullAXTree');
  const ids = await tab.evaluate(`[...document.querySelectorAll(${JSON.stringify(BLOCK)})]
    .map((n) => n.dataset.blockId)`);
  const { root } = await tab.send('DOM.getDocument', { depth: 0 });
  /** @type {Record<string, any>} */ const out = {};
  for (const id of ids) {
    const { nodeId } = await tab.send('DOM.querySelector', { nodeId: root.nodeId, selector: `[data-block-id=${id}]` });
    const { node: { backendNodeId } } = await tab.send('DOM.describeNode', { nodeId });
    out[id] = nodes.find((/** @type {any} */ n) => n.backendDOMNodeId === backendNodeId && !n.ignored);
  }
  return out;
}

/** @param {any} node @param {string} name */
const prop = (node, name) => node?.properties?.find((/** @type {any} */ p) => p.name === name)?.value.value;

/** What Chrome hands a screen reader for a focused group, in the order it speaks it: name, role, description.
 * @param {any} node */
function said(node) {
  const role = prop(node, 'roledescription') ?? node?.role?.value;
  return { name: node?.name?.value ?? '', role, description: node?.description?.value ?? '',
    spoken: [node?.name?.value, role, node?.description?.value].filter(Boolean).join(', ') };
}

/** How often `word` is said as a whole word, any case. @param {string} text @param {string} word */
const times = (text, word) =>
  text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w === word.toLowerCase()).length;

for (const width of [390, 1280]) {
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    test(`blocks say their type first, once, at ${width} px in ${scheme} mode`, { timeout: 105000 }, async (t) => {
      const tab = await openEditor(t, width, scheme, undefined, CAPTURES);
      const { press } = keyboard(tab);
      await tab.send('Accessibility.enable');
      const tag = `${width}-${scheme}`;
      /** @type {string[]} */ const journey = [];
      /** @type {Record<string, any>} */ const dumps = {};

      /** Checks the focused block, records what it says, and shoots it with its focus ring.
       * @param {string} key @param {string} id @param {number} at */
      const stopAt = async (key, id, at) => {
        const nodes = await blockNodes(tab);
        const [focused] = Object.entries(nodes).filter(([, n]) => prop(n, 'focused') === true);
        assert.equal(focused?.[0], id, `${key} focuses ${id}`);
        const now = said(focused[1]);
        assert.deepEqual([now.name, now.role, now.description], [NAMES[id], 'block', `${at} of 4, selected`]);
        assert.ok(now.spoken.startsWith(`${TYPES[id]}: `), `${tag} ${id} says its type first: ${now.spoken}`);
        assert.equal(times(now.spoken, TYPES[id]), 1, `${tag} ${id} says its type once: ${now.spoken}`);
        assert.equal(times(now.spoken, 'group'), 0, `${tag} ${id} is not said as a group`);
        assert.equal(prop(focused[1], 'roledescription'), 'block');
        journey.push(`| ${key} | ${id} | ${now.spoken} |`);
        await tab.evaluate(`document.activeElement.scrollIntoView({ block: 'center' })`);
        await tab.shot(`focus-${id}`);
        return nodes;
      };

      for (let i = 0; i < 40 && !(await tab.evaluate('!!document.activeElement?.dataset?.blockId')); i++) {
        await press('Tab');
      }
      dumps.headingSelected = (await stopAt('Tab…', 'h1', 1)).h1;
      await press('ArrowDown');
      const atParagraph = await stopAt('ArrowDown', 'p1', 2);
      dumps.longParagraphSelected = atParagraph.p1;
      dumps.headingNotSelected = atParagraph.h1;
      assert.equal(said(atParagraph.h1).description, '1 of 4', 'a block left behind is no longer selected');
      await press('ArrowDown');
      dumps.imageSelected = (await stopAt('ArrowDown', 'img', 3)).img;
      await press('ArrowDown');
      dumps.actionSelected = (await stopAt('ArrowDown', 'a1', 4)).a1;
      await press('Home');
      await stopAt('Home', 'h1', 1);

      // The cut keeps a start of the words that a reader of the name can still match ("…" marks the cut).
      const cut = said(dumps.longParagraphSelected).name.slice('Paragraph: '.length);
      assert.ok([...cut].length <= 48 && cut.endsWith('…'), cut);
      if (CAPTURES) {
        await mkdir(CAPTURES, { recursive: true });
        await writeFile(join(CAPTURES, `ax-${tag}.json`), `${JSON.stringify(dumps, null, 2)}\n`);
        const head = '| Key | Focus | Said (name, role, description) |\n|---|---|---|';
        await writeFile(join(CAPTURES, `journey-${tag}.md`), `${head}\n${journey.join('\n')}\n`);
      }
      t.diagnostic(`${tag}: ${journey.join(' / ')}`);
    });
  }
}
