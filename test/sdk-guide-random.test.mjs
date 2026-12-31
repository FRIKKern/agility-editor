// An author who writes letter by letter while somebody else's version is opened with the guide's `openTheirs`, in random
// orders: text boxes, forms, Enter, slow and lost answers, and an app that saves at each edit. After each step every
// word is somewhere the author can read it, or in Barkpark, and leaving the page asks about those that aren't.
// SEEDS=<count> runs more of them, SEED=<n> one alone.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { mountAgilityEditor } from '@agility/editor';
import { initialPage, service } from '../test-support/field-flow-service.mjs';
import { document, run, window } from '../test-support/guide-samples.mjs';

const { Event, KeyboardEvent } = window;
const FORM = '[aria-label="Edit paragraph"][role=group]', BOX = '[data-slot=agility-text]';
/** Numbers from 0 to 1, the same for the same seed. @param {number} seed */
const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** @param {number} seed */
async function day(seed) {
  const next = random(seed), pick = (/** @type {any[]} */ list) => list[Math.floor(next() * list.length)];
  const [host, besideIt] = [0, 1].map(() => document.body.appendChild(document.createElement('div')));
  /** @type {any} */ let page = initialPage();
  /** @type {string[]} */ const log = [], typed = [], stored = [];
  /** @type {((how: string) => void)[]} */ const waiting = [];
  let revision = 0, posts = 0, slow = false;
  const request = async (/** @type {any} */ url, /** @type {any} */ init) => {
    void url;
    const how = !slow ? 'answer' : await new Promise((done, fail) => {
      waiting.push(done);
      init.signal?.addEventListener('abort', () => fail(init.signal.reason), { once: true });
    });
    if (how === 'lost') throw new TypeError('Offline');
    if (init.method === 'GET') return Response.json({ result: page });
    posts += 1;
    const { patch } = JSON.parse(String(init.body)).mutations[0];
    if (patch.ifRevisionID !== page.rev) return Response.json({ error: { code: 'precondition_failed',
      details: { expected: patch.ifRevisionID, actual: page.rev } } }, { status: 412 });
    page = { ...page, ...patch.set, rev: `r${++revision}` };
    stored.push(JSON.stringify(page));
    if (how === 'stored, but lost') throw new TypeError('Offline');
    return Response.json({ results: [{ rev: page.rev }] });
  };
  const app = await mountAgilityEditor(host, { barkpark: { ...service().options, request } });
  /** @type {AbortController[]} */ const limits = [];
  const limited = { timeout: () => { limits.push(new AbortController()); return limits.at(-1)?.signal; } };
  // The app as the guide has it, but for a count of the pages that were replaced.
  const sample = { get unsaved() { return app.unsaved; }, reopen: (/** @type {any} */ options) =>
    app.reopen(options).then((answer) => { replaced += 1; return answer; }) };
  const { openTheirs, warn } = await run(['theirs', 'leave'],
    { mountAgilityEditor, app: sample, besideIt, AbortSignal: limited }, 'openTheirs, warn');
  if (next() < 0.5) app.editor.addEventListener('bp-agility:ops', () => { app.save().catch(() => {}); });
  /** @type {(() => void)[]} */ const opened = [];
  let opening = 0, replaced = 0, midword = 0;
  slow = next() < 0.7;

  const box = () => /** @type {HTMLTextAreaElement | null} */ (host.querySelector(BOX));
  const form = () => /** @type {HTMLElement | null} */ (host.querySelector(FORM));
  const press = (/** @type {string} */ name) => /** @type {HTMLElement | null} */ (
    host.querySelector(`ui-button[aria-label="${name}"] [data-slot=button]`))?.click();
  const tick = () => next() < 0.3 ? pause(1) : next() < 0.5 ? Promise.resolve() : undefined;
  const answer = () => waiting.splice(Math.floor(next() * waiting.length), 1)[0]?.(
    pick(['answer', 'answer', 'answer', 'lost', 'stored, but lost']));

  /** Writes a word nobody else writes, a letter at a time, while answers come. */
  async function write() {
    const field = /** @type {HTMLTextAreaElement} */ (document.activeElement);
    if (!field?.matches('textarea')) return;
    const word = `${100 + typed.length}word${pick(['a', 'b'])}`, seen = replaced;
    log.push(`write ${word} in the ${field.matches(BOX) ? 'box' : 'form'}`);
    let done = '';
    for (const letter of `${word}.`) {
      if (document.activeElement !== field) {
        // Their version may come between two letters, with all that was written until then. Nothing else may.
        await pause(1);
        assert.ok(replaced > seen, `the field was closed while the author wrote ${word}`);
        if (done.length > 3) typed.push(done);
        return;
      }
      field.setRangeText(done ? letter : ` ${letter}`, field.selectionStart, field.selectionEnd, 'end');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      done += letter;
      if (next() < 0.15) { log.push('… an answer comes'); answer(); }
      // The app may ask with a question of the browser's own, and the author writes on in the same box.
      if (next() < 0.03) { log.push(`… yes, after ${done}`); midword += 1; STEPS.yes(); }
      await tick();
    }
    typed.push(word);
  }
  const STEPS = {
    async open() {
      // With a form open, only opening a box beside it is tried: the rest is known to close the form on main as well.
      if (box()) return;
      const id = form() ? 'p1' : pick(['h1', 'p1']);
      app.editor.focusBlock(id);
      host.querySelector(`[data-block-id="${id}"]`)?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await write();
    },
    async form() {
      if (box() || form()) return;
      app.editor.select(['p1']);
      press('Edit paragraph');
      await write();
    },
    write,
    enter() {
      const field = box();
      if (!field || form()) return;
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    },
    leave() { if (!form()) box()?.blur(); },
    apply() { if (form() && !box()) press('Apply paragraph'); },
    save() { app.save().catch(() => {}); },
    somebody() {
      page = structuredClone(page);
      page.rev = `r${++revision}`;
      page.sections[0].blocks[0].text = `Theirs ${revision}`;
    },
    yes() {
      const before = posts, text = form() && 'form';
      opening += 1;
      openTheirs().then((/** @type {() => void} */ done) => {
        opened.push(done);
        log.push('… theirs is open');
        assert.equal(posts, before, 'what the author threw away was stored');
        assert.ok(!text, 'it was opened over a form');
      }, (/** @type {Error} */ error) => {
        if (error.name === 'AssertionError') throw error;
        log.push(`… refused: ${error.message}`);
      }).catch((/** @type {Error} */ error) => { wrong ??= error; }).finally(() => { opening -= 1; });
    },
    answer,
    limit() { limits.pop()?.abort(new DOMException('Too late', 'TimeoutError')); },
  };
  /** @type {Error | undefined} */ let wrong;
  const values = (/** @type {Element} */ place) => [place.textContent,
    ...[...place.querySelectorAll('textarea')].map(({ value }) => value)].join('\n');
  function account() {
    if (wrong) throw wrong;
    const here = values(host), beside = values(besideIt), kept = stored.join('\n');
    const asks = !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    for (const word of typed) {
      assert.ok([here, beside, kept].some((text) => text.includes(word)), `${word} is gone`);
      if (!kept.includes(word)) assert.ok(asks, `leaving doesn’t ask about ${word}`);
    }
  }
  try {
    for (let i = 0; i < 40; i += 1) {
      const name = pick(['open', 'open', 'open', 'form', 'write', 'write', 'enter', 'leave', 'apply', 'save', 'somebody',
        'yes', 'yes', 'yes', 'answer', 'answer', 'answer', 'limit']);
      log.push(name);
      await STEPS[/** @type {keyof STEPS} */ (name)]();
      await tick();
      // A word on its way from a box to the page is in neither for a moment; the author can't leave in it.
      await pause(1);
      account();
    }
    while (waiting.length || opening) { waiting.shift()?.('answer'); await pause(1); }
    account();
    return { words: typed.length, opened: opened.length, form: log.includes('form'), midword };
  } catch (error) {
    /** @type {Error} */ (error).message += `\nSEED=${seed}\n${log.slice(-14).join('\n')}`;
    throw error;
  } finally {
    opened.forEach((done) => done());
    window.removeEventListener('beforeunload', warn);
    slow = false;
    app.destroy();
    host.remove();
    besideIt.remove();
  }
}

test('in random orders no word is lost, no field closes while the author writes, and leaving asks', async () => {
  const one = process.env.SEED, count = Number(process.env.SEEDS ?? 60), sum = { words: 0, opened: 0, form: 0, midword: 0 };
  for (let seed = one ? Number(one) : 1; seed <= (one ? Number(one) : count); seed += 1) {
    const { words, opened, form, midword } = await day(seed);
    sum.words += words;
    sum.opened += opened;
    sum.form += Number(form);
    sum.midword += midword;
  }
  // Else it proves nothing.
  if (!one) assert.ok(sum.words > count * 4 && sum.opened > count && sum.form > count / 2 && sum.midword > count, JSON.stringify(sum));
});
