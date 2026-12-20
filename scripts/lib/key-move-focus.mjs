import { deepEqual, equal } from 'node:assert/strict';
import { createM1Page } from '../../src/model/m1-page.js';
import { FOCUS_BOX } from '../../test-support/focus-box.mjs';
import { keyboard, PAINT } from './keyboard-journey.mjs';

export const MOVING = 'moving';
const BLOCK = `[data-block-id="${MOVING}"]`;

export function longMovePage() {
  const page = createM1Page();
  const ids = [...Array.from({ length: 13 }, (_, index) => `line-${index + 1}`), MOVING];
  page.blocks = ids.map((id, index) => ({ id, type: 'paragraph', text: `Garden note ${index + 1}.` }));
  for (const frame of Object.values(page.layout.frames)) {
    frame.places = Object.fromEntries(ids.map((id, index) => [id, { area: [index + 1, 1, index + 2, 7] }]));
  }
  return page;
}

/** @param {import('node:test').TestContext} t */
export async function moveFocus(t, { evaluate, send, click, wait, shot }, at) {
  const { press } = keyboard(send);
  const section = 'document.querySelector("bp-agility")';
  const focus = async () => {
    await evaluate(`document.querySelector('${BLOCK}').scrollIntoView({ block: 'center' })`);
    await click(BLOCK);
    await press('Escape');
    equal(await evaluate('document.activeElement.dataset.blockId'), MOVING);
  };
  const reads = [];
  const record = async (step) => {
    const box = await evaluate(FOCUS_BOX);
    reads.push({ step, ...box });
  };
  await focus();
  await press(' ');
  for (let n = 1; n <= 8; n++) {
    await press('ArrowUp');
    await record(`lift-${n}`);
  }
  await shot(`lift-${at}`);
  await press('Escape');
  await record('put back');

  await focus();
  const rev = await evaluate(`${section}.rev`);
  for (let n = 1; n <= 8; n++) {
    await press('ArrowUp', 1);
    await record(`alt-${n}`);
  }
  await shot(`alt-${at}`);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Alt', code: 'AltLeft', modifiers: 0 });
  await wait(`${section}.rev !== ${JSON.stringify(rev)} && !${section}.readOnly`);
  await evaluate(PAINT);
  await record('saved');
  if (process.env.AGILITY_EVIDENCE_DIR) {
    for (const entry of reads.filter(({ step }) => ['lift-8', 'alt-8', 'saved'].includes(step))) {
      t.diagnostic(JSON.stringify(entry));
    }
  }
  const missed = reads.filter(({ name, ring, whole, onTop }) => name !== MOVING || !ring || !whole || !onTop);
  deepEqual(missed, [], 'every key leaves the whole focused block and its ring visible and on top');
}
