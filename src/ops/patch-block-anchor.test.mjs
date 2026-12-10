import { deepEqual, equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { applyBlockPatch } from './patch-block.js';

const patch = (id, set) => ({ op: 'patch-block', id, set });

test('a heading takes a link target, and undo or an empty patch takes it away again', () => {
  const section = createM1Page();
  const { section: named, inverse } = applyBlockPatch(section, patch('h1', { anchor: 'welcome' }));
  equal(named.blocks[0].anchor, 'welcome');
  equal(Object.hasOwn(applyBlockPatch(named, inverse).section.blocks[0], 'anchor'), false);
  const cleared = applyBlockPatch(named, patch('h1', { anchor: undefined }));
  equal(Object.hasOwn(cleared.section.blocks[0], 'anchor'), false);
  equal(applyBlockPatch(cleared.section, cleared.inverse).section.blocks[0].anchor, 'welcome');
});

test('a link target another heading or the page uses, or a badly shaped one, is refused', () => {
  const section = createM1Page();
  section.blocks.push({ id: 'h2', type: 'heading', heading: 'More', anchor: 'more' });
  for (const anchor of ['more', section.id, 'two words', '', '#more', 7]) {
    throws(() => applyBlockPatch(section, patch('h1', { anchor })), { name: 'OpRefused' }, String(anchor));
  }
  deepEqual(applyBlockPatch(section, patch('h2', { anchor: 'more' })).section.blocks.at(-1).anchor, 'more');
  throws(() => applyBlockPatch(section, patch('p1', { anchor: 'intro' })), { name: 'OpRefused' }, 'headings only');
});
