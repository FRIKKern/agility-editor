// What an author sees where one thing lies on another, or comes and goes: worked out by the browser's own rules, from
// the styles and animations that are there. How a real browser draws is tried in Chrome, on GitHub.

/** How far `one` has come, from 0 to 1: straight on, whatever its curve. @param {any} one a written down animation */
export const partOf = ({ how, currentTime }) =>
  Math.max(0, Math.min(1, (currentTime - (how.delay ?? 0)) / how.duration));

/** What the newest animation in `running` makes of `name` on `node` right now. Undefined when none does. Between two
 * words it is 'coming', and a number is counted out. An end that isn't said is the node's own: 1, or 'own'.
 * @param {any[]} running @param {any} node @param {string} name @returns {any} */
export function valueOf(running, node, name) {
  const one = running.filter((each) => each.node === node && name in each.keys[0]).at(-1);
  if (!one) return undefined;
  const { keys, how, currentTime } = one, past = currentTime - (how.delay ?? 0), part = partOf(one);
  if (past < 0 || (past >= how.duration && how.fill !== 'forwards')) return undefined;
  const steps = keys.map((/** @type {any} */ key, /** @type {number} */ i) =>
    ({ at: key.offset ?? i / (keys.length - 1), is: key[name] }));
  if (steps.at(-1).at < 1) steps.push({ at: 1, is: typeof keys[0][name] === 'number' ? 1 : 'own' });
  const next = steps.findIndex((/** @type {any} */ { at }) => at > part);
  const to = steps.at(next), from = steps.at(next - 1);
  if (next < 0 || from.is === to.is) return to.is;
  if (typeof from.is !== 'number') return 'coming';
  return Math.round(100 * (from.is + (to.is - from.is) * (part - from.at) / (to.at - from.at))) / 100;
}

/** The layers `node` is in, from `root` and in. One with a number for its layer holds all that is in it. One without
 * lies in the layer it is in itself, with what is in it.
 * @param {any} root @param {any} node @param {(node: any) => any} moving a layer an animation gives */
function layersOf(root, node, moving) {
  const chain = [];
  for (let at = node; at !== root; at = at.parentElement) chain.unshift(at);
  /** @type {{ at: any, z: number }[]} */ const out = [];
  let loose = null;
  for (const at of chain) {
    // Every block has a place of its own (src/chrome/layout.css).
    if (!at.style.position && at.dataset.slot !== 'agility-block') continue;
    const z = String(moving(at) ?? at.style.zIndex);
    loose = /^-?\d+$/.test(z) ? null : at;
    if (!loose) out.push({ at, z: Number(z) });
  }
  if (loose) out.push({ at: loose, z: 0 });
  return out;
}

/** Whether `a` is drawn after `b`, and so over it. @param {any} root the layer both are in @param {any} a
 * @param {any} b @param {(node: any) => any} [moving] */
export function liesOver(root, a, b, moving = () => undefined) {
  const [one, other] = [a, b].map((node) => layersOf(root, node, moving));
  let i = 0;
  while (one[i] && one[i].at === other[i]?.at) i++;
  // One of them is what the layer itself shows: over what lies under the layer's own, and under the rest.
  if (!one[i] && other[i]) return other[i].z < 0;
  if (one[i] && !other[i]) return one[i].z >= 0;
  if (one[i] && one[i].z !== other[i].z) return one[i].z > other[i].z;
  return !!((one[i]?.at ?? a).compareDocumentPosition(other[i]?.at ?? b) & 2);
}
