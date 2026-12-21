// M5.1's contracts and loss ledgers, checked against what they promise. Every audit takes the editor's modules
// (loaded from a src/ tree, so a planted copy can be audited too) and returns what it read and every failure it found.
// Literal expectations check the contracts first. Ledger expectations then follow from the contracts alone.
import { isDeepStrictEqual } from 'node:util';
import { compareContracts } from './m5-expectations.mjs';

/** @typedef {Readonly<{ type: string, role: string, fields: readonly string[], bindingModes: readonly string[],
 *   targets: readonly string[] }>} Contract */
/** @typedef {{ TYPE_CONTRACTS: Readonly<Record<string, Contract>>, getTypeContract: (t: unknown) => Contract | null,
 *   BLOCK_CONTRACTS: Readonly<Record<string, { fields: readonly string[], bindingModes: readonly string[] }>>,
 *   BLOCK_ROLES: Record<string, unknown>, previewTurnInto: Function, applyTurnInto: Function, lossLedger: Function,
 *   typeLedger: Function, ledgerSignoff: Function }} Src */

const MODES = ['text', 'rich', 'media', 'link', 'value'];
const SEGMENT = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;
const RESERVED = new Set(['id', 'type', 'binding']);
const PALETTE = ['action', 'callout', 'cards', 'figure', 'heading', 'image', 'paragraph', 'quote'];
export const UNSIGNED = Object.freeze({ status: 'unsigned', signer: 'owner' });

const sorted = (/** @type {Iterable<string>} */ list) => [...list].sort();
const unique = (/** @type {readonly unknown[]} */ list) => new Set(list).size === list.length;

/** The types `docs/TYPE-CONTRACTS.md` names under "How the 30 were chosen", bullet by bullet. @param {string} doc */
export function documentedTypes(doc) {
  const section = doc.split(/^## How the 30 were chosen$/m)[1]?.split(/^## /m)[0] ?? '';
  const bullets = section.replace(/\n {2,}/g, ' ').split('\n').filter((line) => line.startsWith('- '));
  return bullets.map((line) => {
    const list = line.slice(2).replace(/^[^:]*:\s*/, '').replace(/, which .*$/, '').replace(/[;.]$/, '');
    return list.split(/,\s*|\s+and\s+/).map((word) => word.trim()).filter(Boolean);
  });
}

/**
 * Each contract is well formed: its own type, a known role, unique safe field paths, known binding modes and targets
 * that are other contract types; frozen, found by getTypeContract, and named in the doc.
 * @param {Src} src @param {string} doc
 */
export function auditContracts(src, doc) {
  const failures = compareContracts(src.TYPE_CONTRACTS);
  const types = Object.keys(src.TYPE_CONTRACTS);
  const fail = (/** @type {string} */ type, /** @type {string} */ what) => failures.push(`${type}: ${what}`);
  for (const type of types) {
    const c = src.TYPE_CONTRACTS[type];
    if (c.type !== type) fail(type, `names itself ${c.type}`);
    if (!Object.hasOwn(src.BLOCK_ROLES, c.role)) fail(type, `role ${c.role} is no block role`);
    if (!Array.isArray(c.fields) || !unique(c.fields)) fail(type, 'fields are not a list of unique paths');
    for (const field of c.fields ?? []) {
      const parts = String(field).split('.');
      if (!parts.every((part) => SEGMENT.test(part)) || RESERVED.has(parts[0])) fail(type, `unsafe field ${field}`);
    }
    if (!unique(c.bindingModes) || c.bindingModes.some((m) => !MODES.includes(m))) fail(type, 'bad binding modes');
    if (!unique(c.targets) || c.targets.some((t) => t === type || !types.includes(t))) fail(type, 'bad targets');
    if (![c, c.fields, c.bindingModes, c.targets].every(Object.isFrozen)) fail(type, 'the contract is not frozen');
    if (src.getTypeContract(type) !== c) fail(type, 'getTypeContract does not find it');
    if (!c.fields.length && type !== 'divider') fail(type, 'declares no field');
  }
  for (const odd of ['__proto__', 'constructor', 'toString', 7, null, undefined]) {
    if (src.getTypeContract(odd) !== null) fail(String(odd), 'getTypeContract finds a contract');
  }
  if (!isDeepStrictEqual(sorted(Object.keys(src.BLOCK_CONTRACTS)), PALETTE)) fail('palette', 'not the 8 M1 types');
  for (const [type, p] of Object.entries(src.BLOCK_CONTRACTS)) {
    const c = src.getTypeContract(type);
    if (!c || c.fields !== p.fields || c.bindingModes !== p.bindingModes) fail(type, 'palette differs from catalog');
  }
  const lists = documentedTypes(doc), named = lists.flat();
  if (!unique(named)) fail('doc', 'names a type twice');
  if (!isDeepStrictEqual(sorted(named), sorted(types))) fail('doc', `names ${sorted(named)}, not the contracts`);
  if (!isDeepStrictEqual(lists.map((l) => l.length), [21, 2, 7])) fail('doc', 'its lists are not 21 + 2 + 7');
  if (!doc.includes(`contracts exist for the ${types.length} most-used types`)) {
    fail('doc', `does not state ${types.length} contracts`);
  }
  return { types: types.length, failures };
}

/** A stored block of a type: every declared field filled, a legacy key and a binding. @param {Contract} c */
function storedBlock(c) {
  /** @type {Record<string, any>} */ const block = { id: `b-${c.type}`, type: c.type };
  for (const field of c.fields) {
    const parts = field.split('.'), leaf = /** @type {string} */ (parts.pop());
    let at = block;
    for (const part of parts) at = at[part] ??= {};
    at[leaf] = `${c.type}:${field}`;
  }
  block.legacyNote = `${c.type}:legacy`;
  block.binding = { field: 'title', mode: c.bindingModes[0] ?? 'text' };
  return block;
}

/** Every stored path of a block but its id and type: each leaf, the binding as one. @param {Record<string, any>} b */
function storedPaths(b, prefix = '') {
  return Object.entries(b).flatMap(([key, value]) => (!prefix && (key === 'id' || key === 'type')) ? []
    : value && typeof value === 'object' && key !== 'binding' ? storedPaths(value, `${prefix}${key}.`)
      : [prefix + key]);
}

const get = (/** @type {any} */ obj, /** @type {string} */ path) => path.split('.').reduce((at, k) => at?.[k], obj);
const covers = (/** @type {readonly string[]} */ drops, /** @type {string} */ path) =>
  drops.some((d) => d === path || path.startsWith(`${d}.`));

/** The declared ledger, worked out from the two contracts. @param {Contract} from @param {Contract} to */
function declared(from, to) {
  const kept = sorted(from.fields.filter((f) => to.fields.includes(f)));
  const dropped = sorted(from.fields.filter((f) => !to.fields.includes(f)));
  const modes = { kept: sorted(from.bindingModes.filter((m) => to.bindingModes.includes(m))),
    dropped: sorted(from.bindingModes.filter((m) => !to.bindingModes.includes(m))) };
  return { from: from.type, to: to.type, kept, dropped, bindingModes: modes,
    roundTrip: { exact: !dropped.length && !modes.dropped.length, restores: kept, loses: dropped }, signoff: UNSIGNED };
}

/** The maps a pair is checked with: every shared field in place, and the source's first field to the target's first.
 * @param {Contract} from @param {Contract} to @returns {Record<string, string>[]} */
function maps(from, to) {
  const same = Object.fromEntries(from.fields.filter((f) => to.fields.includes(f)).map((f) => [f, f]));
  return from.fields.length && to.fields.length ? [same, { [from.fields[0]]: to.fields[0] }] : [same];
}

/**
 * One conversion, previewed and applied: every stored path arrives where the map says or is named in the drops, the
 * preview's ledger says exactly that, the op is refused with any other drops, and its inverse restores the block.
 * @param {Src} src @param {Contract} from @param {Contract} to @param {Record<string, string>} map
 */
function auditConversion(src, from, to, map) {
  const failures = [], name = `${from.type} → ${to.type} ${JSON.stringify(map)}`;
  const fail = (/** @type {string} */ what) => failures.push(`${name}: ${what}`);
  const block = storedBlock(from), section = { id: 's1', blocks: [block] };
  const { drops, ledger } = src.previewTurnInto(block, to.type, map);
  const carried = from.bindingModes.includes(block.binding.mode) && to.bindingModes.includes(block.binding.mode);
  const kept = sorted([...Object.keys(map), ...(carried ? ['binding'] : [])]);
  const paths = storedPaths(block);
  if (!isDeepStrictEqual(drops, sorted(new Set(drops)))) fail('drops are not sorted and unique');
  for (const path of paths) {
    const keeps = kept.includes(path);
    if (keeps === covers(drops, path)) fail(`${path} is ${keeps ? 'kept and dropped' : 'lost silently'}`);
  }
  for (const d of drops) {
    if (!paths.some((p) => p === d || p.startsWith(`${d}.`))) fail(`drops ${d}, which the block does not store`);
    if (kept.some((k) => k === d || k.startsWith(`${d}.`))) fail(`drops ${d}, which the map keeps`);
  }
  for (const f of declared(from, to).dropped) {
    if (!Object.hasOwn(map, f) && !covers(drops, f)) fail(`declared drop ${f} is not in the drops`);
  }
  const mapped = sorted(Object.keys(map)).map((key) => ({ from: key, to: map[key] }));
  const want = { from: from.type, to: to.type, mapped, kept, dropped: drops, signoff: UNSIGNED };
  const { declared: said, version, ...rest } = ledger;
  if (!isDeepStrictEqual({ ...rest }, want)) fail(`the block ledger is ${JSON.stringify(rest)}`);
  const { version: v2, ...promise } = said ?? {};
  if (!isDeepStrictEqual({ ...promise, bindingModes: { ...promise.bindingModes },
    roundTrip: { ...promise.roundTrip } }, declared(from, to))) fail('the declared ledger is not the contracts\' ');
  if (!Number.isInteger(version) || version !== v2) fail('ledger versions differ');
  let result;
  try {
    result = src.applyTurnInto(section, { op: 'turn-into', id: block.id, type: to.type, map, drops });
  } catch (error) {
    fail(`the op with the preview's drops is refused: ${error.message}`);
    return failures;
  }
  const out = result.section.blocks[0];
  if (out.id !== block.id || out.type !== to.type) fail('the converted block lost its id or type');
  for (const [source, target] of Object.entries(map)) {
    if (!isDeepStrictEqual(get(out, target), get(block, source))) fail(`${source} did not arrive at ${target}`);
  }
  if (carried !== Object.hasOwn(out, 'binding')) fail('the binding is carried against its modes');
  const extra = Object.keys(out).filter((k) => !['id', 'type', 'binding'].includes(k)
    && !Object.values(map).some((t) => t.split('.')[0] === k));
  if (extra.length) fail(`the converted block holds ${extra}, which no map wrote`);
  const wrong = [[...drops, 'zz.extra'], drops.slice(1), [...drops].reverse()]
    .filter((stated) => !isDeepStrictEqual(stated, drops));
  for (const stated of wrong) {
    try {
      src.applyTurnInto(section, { op: 'turn-into', id: block.id, type: to.type, map, drops: stated });
      fail(`the op is accepted with drops ${JSON.stringify(stated)}`);
    } catch (error) {
      if (error?.code !== 'drops') fail(`wrong drops refused as ${error?.code}, not drops`);
    }
  }
  const back = src.applyTurnInto(result.section, result.inverse).section;
  if (!isDeepStrictEqual(back, section)) fail('the inverse does not restore the block');
  return failures;
}

/** Every ordered pair of contract types, each with every map from `maps`. @param {Src} src */
export function auditLedgers(src) {
  const contracts = Object.values(src.TYPE_CONTRACTS);
  const failures = [];
  let conversions = 0, pairs = 0;
  for (const from of contracts) {
    for (const to of contracts) {
      pairs++;
      for (const map of maps(from, to)) {
        conversions++;
        try {
          failures.push(...auditConversion(src, from, to, map));
        } catch (error) {
          failures.push(`${from.type} → ${to.type}: threw ${error?.message}`);
        }
      }
    }
  }
  return { pairs, conversions, failures };
}
