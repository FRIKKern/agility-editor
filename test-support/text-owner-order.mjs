// The order of things in the text-owner cases. A save's answer waits until the case lets it go, so no case depends on
// how fast the machine is. What needs a save on its way looks for it just before and just after, and stops the case
// when it isn't there.
import { setTimeout as sleep } from 'node:timers/promises';
import { until } from './dev-editor-tab.mjs';

/** The page doesn't let the author do what the case is about: a fault of the page, not of the case. */
export class Refused extends Error {}
export const NOTHING = 'this case tested nothing';
export const must = (/** @type {unknown} */ ok, /** @type {string} */ what) => {
  if (!ok) throw new Error(`${NOTHING}: ${what}`);
};
/** Whether something becomes so. A page on a busy machine gets the time it needs.
 * @param {() => unknown} check */
export async function soon(check, ms = 4000) {
  for (const end = performance.now() + ms; ; await sleep(40)) {
    if (await check()) return true;
    if (performance.now() > end) return false;
  }
}

/** Until no save is on its way, by the server's own count, and nothing has changed for `least` ms: on the page, in
 * what it says, or on the server. One that is about to save gets longer. A page on a busy machine can stand still
 * while it is looked at, and its own clock with it. That is no calm, so the time from one look to the next counts for
 * little then.
 * @param {() => Promise<{ now: string, busy: boolean, soon: boolean }>} look */
export async function atRest(look, least = 900) {
  const MOST = 100, end = performance.now() + 60000;
  let last = '', calm = 0, before = performance.now(), quiet = least;
  while (calm < quiet) {
    await sleep(50);
    const { now, busy, soon: saves } = await look(), at = performance.now();
    calm = now !== last || busy ? 0 : calm + Math.min(at - before, MOST);
    [last, before, quiet] = [now, at, saves ? Math.max(least, 2500) : least];
    if (at > end) throw new Error('the page never came to rest');
  }
}

/** @param {{ evaluate: (code: string) => Promise<any> }} tab
 * @param {Awaited<ReturnType<typeof import('./text-owner-servers.mjs').ownPage>>} server */
export function order({ evaluate }, server) {
  let known = 0;
  /** Lets the page work for a while, by the page's own clock. */
  const react = (ms = 400) => evaluate(`new Promise((done) => setTimeout(() => setTimeout(done, ${ms})))`);
  /** Every save from now on waits for `answered`, or for `server.answer`.
   * @param {import('./text-owner-servers.mjs').Answer} [how] */
  const hold = (how) => { known = server.saves; server.hold(how); };
  /** Until another save is sent. An app waits a little first. */
  const sent = async () => {
    if (!await soon(() => server.saves > known, 6000)) throw new Refused('no save is sent');
    known = server.saves;
  };
  const underway = () => must(server.underway, 'no save is on its way');
  /** Does something while a save is on its way, all the time. @template T @param {() => Promise<T>} run */
  const during = async (run) => {
    underway();
    const gave = await run();
    underway();
    return gave;
  };
  /** Answers the save that is on its way, and lets the page take it in. */
  const answered = async () => {
    underway();
    const before = server.underway;
    known = server.saves;
    must(server.letGo(), 'no save waits for its answer');
    must(await soon(() => server.underway < before || server.saves > known), 'the answer never leaves');
    await react();
  };
  /** An agent changes a paragraph, and the page has been told. @param {string} id @param {string} text */
  const agent = async (id, text) => {
    const before = server.events;
    await server.agent(id, text);
    must(await soon(() => server.events > before), 'the page never hears of the agent');
    await react();
  };
  /** Resets the page, and says yes. It isn't over when this returns. */
  const reset = async () => {
    const yes = `document.querySelector('#reset-dialog ui-dialog-close[value=reset] button')`;
    await evaluate(`document.querySelector('#reset button').click()`);
    await until(() => evaluate(`${yes}?.getClientRects().length > 0`), 'the question');
    await sleep(200);
    await evaluate(`${yes}.click()`);
  };
  return { reset, react, hold, sent, underway, during, answered, agent };
}
