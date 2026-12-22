// What is known about the last publish, in many made-up orders of an author, other people and lost answers. A small model
// keeps the truth, and every sentence the author meets is held against it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { publishedAgain, theirDraft } from '../test-support/barkpark-rows.mjs';
import { mountPanel } from '../test-support/publish-panel.mjs';

const RUNS = Number(process.env.PUBLISH_ORDERS ?? 150), STEPS = 14;
const DO = ['write', 'write', 'save', 'save', 'check', 'check', 'check', 'review', 'review', 'review', 'publish', 'publish',
  'publish', 'publish', 'arrive', 'their publish', 'their draft', 'reopen', 'lock'];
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
  /** The last publish of the version on the screen. @type {{ rev: string, landed: boolean } | null} */ let last = null;
  /** Sent, not there yet. @type {{ arrive: () => Promise<any>, one: any }[]} */ let late = [];
  /** @type {any} */ let review;
  let claimed = false, others = 0, words = 0;
  const here = () => `seed ${seed}: ${done.join(', ')}`;

  server.hooks.answer = async (/** @type {any} */ call, /** @type {() => Promise<Response>} */ answer) => {
    if (call.kind !== 'publish') return answer();
    const fate = pick(FATES), rev = call.op.ifRevisionID;
    done.push(`(${fate})`);
    if (last?.rev !== rev) last = { rev, landed: false };
    const one = last;
    const arrive = async () => {
      const response = await answer();
      if (response.ok) one.landed = true;
      return response;
    };
    claimed = false;
    if (fate === 'ok') return arrive();
    if (fate === 'refused') return Response.json({ error: { code: 'forbidden' } }, { status: 403 });
    if (fate === 'worked') await arrive();
    if (fate === 'late') late.push({ arrive, one });
    throw new TypeError('Failed to fetch');
  };
  /** Holds one sentence against the truth. @param {string} text */
  function hear(text) {
    if (/nothing (?:was|is) published/i.test(text)) {
      met.no += 1;
      claimed = true;
      assert.ok(!last?.landed, `${here()}\nsaid: ${text}`);
    }
    if (/^(?:Published\.|Your last publish went through)/.test(text)) {
      met.yes += 1;
      assert.ok(last?.landed, `${here()}\nsaid: ${text}`);
    }
    if (/isn’t clear whether/.test(text)) {
      met.unknown += 1;
      assert.ok(last, `${here()}\nsaid: ${text}`);
    }
  }
  const attempt = async (/** @type {() => Promise<any>} */ work) => {
    try { return await work(); } catch (/** @type {any} */ error) { hear(error.message); return undefined; }
  };
  /** @type {Record<string, () => any>} */
  const steps = {
    write: () => app.editor.apply({ op: 'patch-block', id: 'p1', set: { text: `Words ${words += 1}` } }, 'Edited'),
    check, lock: () => { app.editor.readOnly = !app.editor.readOnly; },
    // A save that is taken is a new version, which nobody has published.
    save: async () => { if (await app.save().catch(() => null)) last = app.published ? last : null; },
    review: async () => { review = await attempt(() => app.reviewPublish()) ?? review; },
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
    },
  };
  for (let step = 0; step < STEPS; step += 1) {
    const name = pick(DO);
    done.push(name);
    await steps[name]();
    hear(app.publishBlock);
    hear(status.textContent);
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
  for (let seed = 1; seed <= RUNS; seed += 1) await t.test(`order ${seed}`, (one) => run(one, seed, met));
  for (const [kind, count] of Object.entries(met)) assert.ok(count > 0, `${kind} was never met`);
});
