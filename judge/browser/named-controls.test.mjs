import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IN_VIEW, lacks, ON_THE_PAGE } from './named-controls.mjs';

/** @typedef {import('./named-controls.mjs').Control} Control */
// What the page with View open reads as, in the page's own order; every read says the group a control stands in.
/** @type {Control[]} */ const READ = [
  ['button', '+ Block', ''], ['radio', 'Web', 'Preview surface'], ['radio', 'Email', 'Preview surface'],
  ['radio', 'Terminal', 'Preview surface'], ['button', 'More', ''], ['button', 'Check page', ''],
  ['button', 'Publish request', ''], ['radio', 'Wide', 'Screen size'], ['radio', 'Compact', 'Screen size'],
  ['button', 'View', ''], ['radio', '375 px', 'Preview width'], ['radio', '430 px', 'Preview width'],
  ['radio', '768 px', 'Preview width'], ['radio', '1280 px', 'Preview width'], ['radio', '1440 px', 'Preview width'],
  ['radio', 'Off', 'Grid guides'], ['radio', 'On', 'Grid guides'], ['combobox', 'Test text Your own text', ''],
  ['button', 'Undo', 'Edit'], ['button', 'Redo', 'Edit'], ['button', 'Go to Check page', ''],
];
const WANTED = [...ON_THE_PAGE, ...IN_VIEW];

test('each control taken away alone is named, however many others there are', () => {
  for (const [at, [role, name]] of READ.entries()) {
    const others = Array.from({ length: 30 }, (_, i) => /** @type {Control} */ (['button', `Other ${i}`, '']));
    const said = lacks([...READ.toSpliced(at, 1), ...others], WANTED);
    assert.equal(said.length, 1, name);
    assert.ok(said[0].startsWith(`no ${role} "${name}"`), said[0]);
  }
});
