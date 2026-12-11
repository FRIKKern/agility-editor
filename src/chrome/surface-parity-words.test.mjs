// The Proof note's words: a dead #link carries its block for Show, and Email that can't be built names its blocks.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { createSurfaceParity } from './surface-parity-checks.js';
import { proofNoteText } from './surface-parity-words.js';

/** @param {object[]} blocks */
const page = (blocks) => ({ id: 'story', type: 'section', blocks });

test('a dead #link is a problem on Web with its block, and Email that can’t be built names its blocks', () => {
  const section = page([{ id: 'h', type: 'heading', heading: 'Trail', level: 1 },
    { id: 'jump', type: 'link', label: 'Jump', href: 'bad url' },
    { id: 'go', type: 'action', label: 'Go', href: '#nope' }]);
  const parity = createSurfaceParity(section)(80);
  // The dead link carries its block, so the Proof gives it Show, as it does a refused image.
  deepEqual(parity.deadLinks, [{ blockId: 'go', fix: 'href',
    message: 'Action “Go” links to #nope, but no heading on this page has that link target.' }]);
  equal(parity.email.blocked, true);
  const names = new Map([['jump', 'Jump'], ['go', 'Go']]);
  const note = proofNoteText(parity, 80, names).split('\n');
  equal(note[0], parity.deadLinks[0].message);
  match(note[1], /^Email can’t be built until “Jump” is fixed and Terminal shows /);
  match(proofNoteText(parity, 80).split('\n')[1], /^Email can’t be built until the issue its preview lists is fixed/);
});
