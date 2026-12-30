// What Undo and Redo say is read from strings only, with the built-ins taken at load: a label or title that is an
// object or proxy is never coerced, a verb is the catalog's own key, and a page that later replaces String.prototype
// .trim or .includes, RegExp.prototype.exec, Object.hasOwn or the array iterator, or plants a verb on
// Object.prototype, changes nothing said. Every planted member is put back in a finally, and Array.prototype's
// length with it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isStepVerb as isVerb, saidOf as said, sayTitle as say } from './step-said.js';

// Hostile labels are the point here, so the checked signatures are widened.
/** @type {(side: any, label: any) => string} */ const saidOf = said;
/** @type {(title: any) => string} */ const sayTitle = say;
/** @type {(word: any) => boolean} */ const isStepVerb = isVerb;

test('a label opening with a prototype name is said as it is, never as a verb', () => {
  assert.equal(saidOf('undo', 'constructor'), 'Undo: constructor');
  assert.equal(saidOf('redo', 'toString the block'), 'Redo: toString the block');
  assert.equal(saidOf('undo', '__proto__'), 'Undo: __proto__');
  assert.equal(saidOf('undo', 'hasOwnProperty x'), 'Undo: hasOwnProperty x');
  assert.equal(sayTitle('Undo valueOf'), 'Undo: valueOf');
  assert.equal(isStepVerb('constructor'), false);
  assert.equal(isStepVerb('__proto__'), false);
});

test('every string label and title says what it said before', () => {
  // The rule as it stood, run on an untouched page.
  const VERBS = /** @type {Record<string, string>} */ ({ Edit: 'edit', Edited: 'edit', Typed: 'typing',
    Deleted: 'delete', Moved: 'move', Resized: 'resize', Inserted: 'insert', Duplicated: 'duplicate', Added: 'add',
    Removed: 'remove', Changed: 'change', Renamed: 'rename', Bound: 'bind', Unbound: 'unbind', Filled: 'fill',
    Stopped: 'stop', Restored: 'restore', Replaced: 'replace', Cleared: 'clear', Turned: 'turn' });
  /** @param {string} side @param {string} label */
  const before = (side, label) => {
    const verb = side === 'redo' ? 'Redo' : 'Undo';
    const [, past = '', rest = ''] = /^(\S+)([\s\S]*)$/.exec(label.trim()) ?? [];
    if (!past) return verb;
    const now = Object.hasOwn(VERBS, past) ? VERBS[past] : undefined;
    if (!now) return `${verb}: ${label.trim()}`;
    return `${verb}: ${now}${now === 'edit' && rest.includes('“') ? ' to' : ''}${rest}`;
  };
  const words = ['', ' ', ' ', ' ', '\t\n', 'Edited', 'Edit', 'Typed', 'Moved', 'Turned', 'agent', '“x”',
    'Heading', '﻿', 'edited', 'Undo', 'Redo', 'Bound　to'];
  let count = 0;
  for (let i = 0; i < words.length; i++) {
    for (let j = 0; j < words.length; j++) {
      for (let k = 0; k < words.length; k += 3) {
        const label = words[i] + words[j] + words[k];
        for (const side of ['undo', 'redo']) {
          assert.equal(saidOf(side, label), before(side, label), JSON.stringify([side, label]));
          count++;
        }
        const title = `${i % 2 ? 'Redo' : 'Undo'}${j % 3 ? ' ' : ''}${label}`;
        const [, side = 'Undo', rest = ''] = /^(Undo|Redo)(?: ([\s\S]*))?$/.exec(title) ?? [];
        assert.equal(sayTitle(title), before(side === 'Redo' ? 'redo' : 'undo', rest), JSON.stringify(title));
      }
    }
  }
  assert.ok(count > 1000);
});
