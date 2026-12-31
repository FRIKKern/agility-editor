// What is known about the last publish, in many made-up orders of an author, other people and lost answers. A small
// model keeps the truth, and every sentence the author meets is held against it. The ordinary run is always the same.
// To run others: PUBLISH_ORDERS=1000 PUBLISH_FROM=1001 node --test test/publish-known-orders.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { publishedAgain, theirDraft } from '../test-support/barkpark-rows.mjs';
import { mountPanel } from '../test-support/publish-panel.mjs';

const RUNS = Number(process.env.PUBLISH_ORDERS ?? 250), FROM = Number(process.env.PUBLISH_FROM ?? 1), STEPS = 14;
const DO = ['write', 'save', 'check', 'review', 'review', 'get ready', 'get ready', 'publish', 'publish', 'publish',
  'publish', 'arrive', 'arrive', 'their publish', 'their draft', 'reopen', 'lock'];
const FATES = ['ok', 'worked', 'never', 'late', 'late', 'refused'];

/** @param {any} t @param {number} seed @param {Record<string, number>} met */
async function run(t, seed, met) {
  let state = seed * 2654435761 >>> 0;
  const pick = (/** @type {any[]} */ list) => {
    state = Math.imul(state ^ (state >>> 15), 2246822519) + 0x9e3779b9 >>> 0;
    return list[(state >>> 8) % list.length];
  };
  const { server, app, status, check } = await mountPanel(t);
  /** @type {string[]} */ const done = [];
  /** The last publish of the version on the screen. `open`: one had no answer, and nothing since rules it out.
   * `base`: what readers had when it was reviewed.
   * @type {{ rev: string, landed: boolean, open: boolean, base: string } | null} */
  let last = null;
  /** Sent, not there yet. @type {{ arrive: () => Promise<any>, one: any }[]} */ let late = [];
  /** @type {any} */ let review, base = '';
  let claimed = false, others = 0, words = 0;
  const here = () => `seed ${seed}: ${done.join(', ')}`;

  server.hooks.answer = async (/** @type {any} */ call, /** @type {() => Promise<Response>} */ answer) => {
    if (call.kind !== 'publish') return answer();
    const fate = pick(FATES), rev = call.op.ifRevisionID;
    done.push(`(${fate})`);
    if (last?.rev !== rev) last = { rev, landed: false, open: false, base };
    const one = last;
    const arrive = async () => {
      const response = await answer();
      if (response.ok) one.landed = true;
      return response;
    };
    claimed = false;
    if (fate === 'ok') {
      const response = await arrive();
      // Refused as out of date: the same request before it can't be taken any more either.
      if (response.status === 409 || response.status === 412) one.open = false;
      return response;
    }
    if (fate === 'refused') return Response.json({ error: { code: 'forbidden' } }, { status: 403 });
    one.open = true;
    if (fate === 'worked') await arrive();
    if (fate === 'late') late.push({ arrive, one });
    throw new TypeError('Failed to fetch');
  };
  /** Holds one sentence against the truth.
   * @param {string} text @param {boolean} [fresh] false for one that may have stood there since before a save */
  function hear(text, fresh = true) {
    if (/nothing (?:was|is) published/i.test(text)) {
      met.no += 1;
      claimed = true;
      assert.ok(!last?.landed && !last?.open, `${here()}\nsaid: ${text}`);
    }
    if (/^(?:Published\.|Your last publish went through)/.test(text)) {
      met.yes += 1;
      assert.ok(last?.landed, `${here()}\nsaid: ${text}`);
    }
    if (/isn’t clear whether/.test(text)) {
      met.unknown += 1;
      assert.ok(last || !fresh, `${here()}\nsaid: ${text}`);
    }
  }
  const attempt = async (/** @type {() => Promise<any>} */ work) => {
    try { return await work(); } catch (/** @type {any} */ error) { hear(error.message); return undefined; }
  };
  /** @type {Record<string, () => any>} */
  const steps = {
    write: () => app.editor.apply({ op: 'patch-block', id: 'p1', set: { text: `Words ${words += 1}` } }, 'Edited'),
    check, lock: () => { app.editor.readOnly = !app.editor.readOnly; },
    // A new version, which nobody has published. A save without a change makes none.
    save: async () => {
      const page = await app.save().catch(() => null);
      if (page?.draft && page.rev !== last?.rev) last = null;
    },
    review: async () => {
      const seen = await attempt(() => app.reviewPublish());
      if (seen) [review, base] = [seen, server.rows.published._rev];
    },
    'get ready': async () => {
      steps.write();
      await steps.save();
      check();
      await steps.review();
    },
    publish: async () => { if (review) await attempt(() => app.publish(review)); },
    arrive: async () => {
      const one = late.shift();
      if (!one || !(await one.arrive()).ok) return;
      met.late += 1;
      assert.ok(!claimed, `${here()}\nit arrived after somebody had said that nothing was published`);
    },
    'their publish': () => { server.rows.published = { ...publishedAgain(), _rev: `theirs${others += 1}` }; },
    'their draft': () => { server.rows.draft = { ...theirDraft(), _rev: `their-draft${others += 1}` }; },
    reopen: async () => {
      const page = await app.reopen({ discard: true }).catch(() => null);
      // The page as it is now. What was sent for another version is history, unless it is what is public.
      if (page && last && page.rev !== last.rev && !(last.landed && /^pub\d/.test(page.rev))) last = null;
      // The draft is still there, so it wasn't published, and Barkpark refuses it now that readers have another page.
      if (last && page?.rev === last.rev && server.rows.published._rev !== last.base) last.open = false;
    },
  };
  for (let step = 0; step < STEPS; step += 1) {
    const name = pick(DO);
    done.push(name);
    await steps[name]();
    hear(app.publishBlock);
    // A save without a change says nothing to the panel, so its doubt may stand until the next press.
    hear(status.textContent, false);
    assert.ok(last || !app.publishUnconfirmed, `${here()}\nstill not clear`);
  }
  // Whatever happened, an author who loads the page again can go on and publish.
  late = [];
  app.editor.readOnly = false;
  server.hooks.answer = null;
  await app.reopen({ discard: true });
  await steps.write();
  await app.save();
  check();
  await app.publish(await app.reviewPublish());
  assert.equal(server.rows.published.sections[0].blocks[1].text, `Words ${words}`, here());
}

test('every sentence about the last publish is true, in many orders', async (t) => {
  const met = { no: 0, yes: 0, unknown: 0, late: 0 };
  for (let seed = FROM; seed < FROM + RUNS; seed += 1) await t.test(`order ${seed}`, (one) => run(one, seed, met));
  for (const [kind, count] of Object.entries(met)) assert.ok(count > 0, `${kind} was never met`);
});
