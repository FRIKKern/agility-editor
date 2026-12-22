// That the text-owner cases which pass can also fail: each one here runs over an editor with one line changed, or a
// server that writes over anything, and must then say what is wrong. Nothing under src/ changes; the server in front of
// the page hands out the changed line. A line that is no longer there is an error: then this file needs the new one.
//   node --test scripts/text-owner-proof.mjs
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { freePort } from '../test-support/chrome-env.mjs';
import { author, Refused } from '../test-support/text-owner-author.mjs';
import { casesOf, titleOf } from '../test-support/text-owner-cases.mjs';
import { startTestChrome } from './lib/chrome.mjs';

const SHELL = 'standalone-shell.js', STATE = 'standalone-save-state.js', STORE = 'standalone-history-store.js';
const ANSWER = 'el.rev = draft.rev;';
/** @param {string} file @param {string} find @param {string} put */
const line = (file, find, put) => ({ files: /** @type {[string, string, string][]} */ ([[file, find, put]]) });
const BLIND = { blind: true };
const BLUR = line(SHELL, ANSWER, `${ANSWER} document.activeElement?.blur();`);
const CARET = line(SHELL, ANSWER, `${ANSWER} document.activeElement?.setSelectionRange?.(999, 999);`);

const THEN = ['it is saved again', 'the author writes on', 'the author takes it back'];

/** The case, what is broken, and what the case must then say. @type {[string, object, RegExp][]} */
const BREAKS = [
  ['writing on, answers after 300 ms, page', BLUR, /closed/],
  ['writing on, answers after 1500 ms, page', line(SHELL, 'if (!more) saveState.succeeded(', 'saveState.succeeded('),
    /too early/],
  ['writing on, no answer at all, page',
    line(STATE, "show(isSave ? 'Saving…' : ''", "show(isSave ? 'Not saved.' : ''"), /gives up/],
  ['writing on, someone else’s version, page', BLIND, /what is stored/],
  ['a letter is being composed when the answer comes, page', BLUR, /the page/],
  ['everything in the box selected when the save fails, page', line(SHELL, 'else saveState.failed(error, kind);',
    'else { saveState.failed(error, kind); document.activeElement?.setSelectionRange?.(999, 999); }'), /the page/],
  ['a move by key during a save, then words in the same paragraph, page',
    line('article-keys.js', 'writes.enqueue({ key: ev.key, group, id: ids[0], frame });', ''), /the page/],
  ['the host locks the page in the middle of a save, with a text open, page',
    line(SHELL, ANSWER, `${ANSWER} el.removeAttribute('readonly');`), /lifts the lock/],
  ['a save is answered while the form is open, page', CARET, /letters are lost/],
  ['a save is answered while a panel field is open, page', CARET, /letters are lost/],
  ['someone else’s version is told of while a text is open, page', BLIND, /written over/],
  ['an agent changes another paragraph while a text is open, page', BLIND, /written over/],
  ['a move sideways by key is held while a save starts and is answered, app',
    line('controller.js', 'if (request.core() && run.clear())', 'if (run.clear())'), /cut short/],
  ['another block is chosen with a text open, page',
    line('text-edit.js', 'if (!wait(held)) finish(false);', 'if (!wait(held)) close(false);'), /letters are lost/],
  ['Undo after a reload that opens another page, at another number, page',
    line(STORE, 'const same = kept?.rev === draft.rev;', 'const same = Boolean(kept);'), /other page/],
  ['Undo after the newer version is loaded, page',
    line('controller.js', 'reset(); host.onRender();', 'epoch += 1; host.onRender();'), /old page|the page/],
  ['Undo after a save that nobody confirmed, page', line(STATE, "unsaved ||= kind === 'save';", 'unsaved = false;'),
    /leaving does not ask/],
  ['Undo after a save that nobody confirmed, app', line('sdk.js',
    "if (kind === 'save' && error.unconfirmed) unconfirmed = true;", ''), /leaving does not ask|all is saved/],
  ['Copy my edit takes a text that is open, page', line('standalone-conflict.js',
    'unsavedText(el.section, hooks.saved()?.section)', 'unsavedText(hooks.saved()?.section)'), /left out/],
  ...THEN.flatMap((next) => ['page', 'app'].map((at) => /** @type {[string, object, RegExp]} */ ([
    `an answer is lost, the page was stored, someone else saves, and ${next}, ${at}`, BLIND, /written over/]))),
];

const all = casesOf({}), parts = Array.from({ length: 4 }, (_, at) => BREAKS.filter((_, i) => i % 4 === at));
describe('each case refuses a page that is wrong', { concurrency: 4 }, () => {
  for (const [i, part] of parts.entries()) test(`part ${i + 1}`, { timeout: 600000 }, async (t) => {
    const port = await freePort();
    assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
    for (const [name, broken, wrong] of part) await t.test(name, { timeout: 120000 }, async (s) => {
      const each = all.find((one) => titleOf(one) === name);
      assert.ok(each, 'there is such a case');
      const a = await author(port, each.at, { ...each.start, broken });
      try {
        const { why } = await each.run(a).catch((error) => {
          if (error instanceof Refused) return { why: [error.message] };
          throw error;
        });
        s.diagnostic(why.join('; '));
        assert.match(why.join('; '), wrong);
      } finally { await a.close(); }
    });
  });
});
