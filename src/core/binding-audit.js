import { acceptsFieldValue, bindingFinding, fieldPath, isFieldType, isRecord } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';

/** @typedef {import('../model/binding.js').DocSchema} Schema */
/** @typedef {Map<string, (Schema['fields'][number] & {key?: string}) | null>} Fields */
/** @typedef {Record<string, unknown>} Values */
/** @typedef {keyof typeof MODES} FieldType */
/** @typedef {'web' | 'email' | 'tui'} Surface */
/** @typedef {import('../model/binding.js').FieldBinding['mode']} Mode */
/** @typedef {{kind: 'bind', candidates: {field: string, mode: Mode}[], field?: string} |
 * {kind: 'create-field', fieldTypes: FieldType[], field?: string} |
 * {kind: 'fix-type', target: 'field' | 'binding' | 'value', fieldTypes: FieldType[]} |
 * {kind: 'add-fallback'} | {kind: 'detach'}} Action */
/** @typedef {{code: string, surface: Surface, stage: 1 | 2, blockId: string | null, field: string | null,
 * path: string, actions: Action[]}} Issue */
/** @typedef {{path: string, block: Values, id: string | null, parent: string, hidden: boolean}} Entry */
/** @typedef {{path: string, field: string | null, mode?: unknown, type?: unknown, fallback?: unknown,
 * primary?: boolean, role?: string, snapshot?: Values}} Ref */

/** @type {Surface[]} */
const SURFACES = ['web', 'email', 'tui'];
const MODES = /** @type {const} */ ({ text: 'text', string: 'text', portableDoc: 'rich', image: 'media',
  url: 'link', number: 'value', boolean: 'value' });
const TYPES = /** @type {FieldType[]} */ (Object.keys(MODES));
const SLOTS = { text: ['heading', 'text', 'content'], rich: ['text', 'content'],
  media: ['src', 'content'], link: ['href', 'content'], value: ['value', 'content'] };

const own = (value, key) => Object.getOwnPropertyDescriptor(value ?? {}, key)?.value;
const list = (value) => Array.isArray(value) ? value : [];
const visible = (value) => typeof value === 'string' && /[^\s\p{Cf}\p{Cc}]/u.test(value);
const read = (doc, field) => fieldPath(field)?.reduce((value, key) =>
  isRecord(value) ? own(value, key) : undefined, doc);
const sameType = (a, b) => a === b || (MODES[a] === 'text' && MODES[b] === 'text');

function same(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every((key) => Object.hasOwn(b, key) && same(own(a, key), own(b, key)));
}

/** @returns {Generator<Entry>} */
function* walk(root, path, parent = '', hidden = false) {
  if (!isRecord(root)) return;
  const block = isRecord(root.block) ? { ...root.block, binding: root.binding ?? undefined }
    : root.sourceType ? { ...root, .../** @type {Values} */ (root.content), type: root.sourceType } : root;
  const id = typeof block.id === 'string' ? block.id : null;
  hidden ||= root.hidden === true || root.visible === false;
  yield { block, path, id, parent, hidden };
  const scope = id ?? own(root.source, 'id') ?? parent;
  for (const key of ['blocks', 'nodes', 'chunks']) {
    for (const [i, child] of list(block[key]).entries()) yield* walk(child, `${path}.${key}[${i}]`, scope, hidden);
  }
  yield* walk(block.child, `${path}.child`, scope, hidden);
}

/** @returns {Ref[]} */
function references({ block, path }) {
  const refs = [];
  const { binding, intent, fallback } = block;
  const role = intent?.role ?? block.role;
  const add = (entry, path, primary = false, snapshot = undefined) => {
    if (!primary && typeof entry === 'string' && refs.some((ref) => ref.field === entry)) return;
    const ref = typeof entry === 'string' && !primary ? { field: entry } : entry ?? {};
    refs.push({ path, primary, snapshot, field: typeof ref.field === 'string' ? ref.field : null,
      mode: ref.mode, type: ref.type, role: ref.role ?? (primary ? role : undefined),
      fallback: ref.fallback ?? (primary && typeof fallback === 'string' ? fallback : undefined) });
  };
  if (binding !== undefined) add(binding, `${path}${block.sourceType ? '.content' : ''}.binding`, true);
  for (const [key, node] of /** @type {const} */ ([['', block], ['intent.', intent]])) {
    for (const [i, ref] of list(node?.boundFieldRefs).entries()) add(ref, `${path}.${key}boundFieldRefs[${i}]`);
  }
  for (const [i, snapshot] of list(block.boundFields).entries()) {
    const { name, type } = snapshot?.field ?? {};
    const prior = refs.find((ref) => ref.field === name);
    if (prior) Object.assign(prior, { type: prior.type === undefined ? type : prior.type, snapshot });
    else add({ field: name, type }, `${path}.boundFields[${i}]`, false, snapshot);
  }
  if (refs.length === 1) refs[0].role ??= role;
  return refs;
}

/** @returns {Fields} */
function indexSchema(fields) {
  const map = new Map();
  for (const field of list(fields)) {
    const name = field?.name;
    if (!fieldPath(name)) continue;
    map.set(name, map.has(name) ? null : field);
  }
  return map;
}

const defined = (field) => isFieldType(field?.type) && typeof field.title === 'string';

function fits(block, type, mode = undefined) {
  const slot = block.type ?? block.kind;
  if (mode === undefined) mode = MODES[type];
  const contract = Object.hasOwn(BLOCK_CONTRACTS, slot) && BLOCK_CONTRACTS[slot];
  return (!contract || contract.bindingModes.includes(mode))
    && !bindingFinding({ id: '', type: slot, binding: { field: 'f', mode } },
      { type: '', fields: [{ name: 'f', type, title: '' }] }, 'binding');
}

function fitsRef(block, ref, type) {
  return (!ref.primary && ref.mode === undefined) || fits(block, type, ref.mode);
}

function empty(value, type) {
  const copy = type === 'image' && isRecord(value) ? own(value, 'src') : value;
  const blocks = type === 'portableDoc' && own(value, 'blocks');
  return value == null || (Array.isArray(blocks) && !blocks.length)
    || (['text', 'string', 'url', 'image'].includes(type) && typeof copy === 'string' && !visible(copy));
}

/** @returns {Action} */
function picker(block, schema, preferred = undefined) {
  const candidates = [...schema.keys()].sort().flatMap((field) => {
    const def = schema.get(field);
    return defined(def) && fits(block, def.type) ? [{ field, mode: MODES[def.type] }] : [];
  });
  const field = candidates.find((item) => item.field === preferred)?.field;
  return { kind: 'bind', candidates, ...(field && { field }) };
}

/** @param {Ref} ref @param {Fields} schema @param {(code: string, actions: Action[]) => void} report */
function auditRef(block, ref, doc, schema, report) {
  const { field } = ref;
  /** @type {Action} */ const detach = { kind: 'detach' };
  const alternate = () => [picker(block, schema), detach];
  if (!fieldPath(field)) return report('binding-path', alternate());

  const def = schema.get(field), value = read(doc, field);
  const types = () => TYPES.filter((type) => fits(block, type));
  /** @param {'field' | 'binding' | 'value'} target */
  const fix = (code, target, fieldTypes) => report(code, [{ kind: 'fix-type', target, fieldTypes }, ...alternate()]);
  if (!schema.has(field)) {
    const names = [...schema.keys()].sort();
    const renamed = names.find((name) => schema.get(name)?.key === field);
    const overlap = names.some((name) => name.startsWith(`${field}.`) || field.startsWith(`${name}.`));
    const fieldTypes = TYPES.filter((type) => fits(block, type, ref.mode)
      && (value == null || acceptsFieldValue(type, value)));
    const actions = [picker(block, schema, renamed)];
    if (!renamed && !overlap && fieldTypes.length) actions.push({ kind: 'create-field', field, fieldTypes });
    report(renamed || overlap || value !== undefined ? 'stale-schema' : 'missing-schema', [...actions, detach]);
    return;
  }
  if (!defined(def)) fix('stale-schema', 'field', types());
  if (!isFieldType(def?.type)) return;
  if (ref.type !== undefined && !sameType(def.type, ref.type)) fix('stale-schema', 'binding', [def.type]);
  if (!fitsRef(block, ref, def.type)) fix('binding-type', 'binding', types());
  if (!empty(value, def.type)) {
    if (!acceptsFieldValue(def.type, value)) fix('binding-value', 'value', [def.type]);
  } else if (!visible(ref.fallback)) report('binding-empty', [{ kind: 'add-fallback' }]);
}

function shadows(before, ref, after, next, value, type) {
  const mode = ref.mode ?? MODES[type];
  if ((next.mode ?? MODES[type]) !== mode || !sameType(ref.type ?? type, next.type ?? type)
    || next.fallback !== ref.fallback || (ref.role && next.role !== ref.role)) return true;
  if (ref.snapshot && ref.snapshot.placeholder !== next.snapshot?.placeholder) return true;
  if (next.snapshot && !same(next.snapshot.value, ref.snapshot ? ref.snapshot.value : value)) return true;
  if (!ref.primary || !Object.hasOwn(SLOTS, mode)) return false;
  const live = value ?? ref.fallback;
  return SLOTS[mode].some((slot) => {
    const expected = slot === 'src' && isRecord(live) ? own(live, slot) : live;
    return !same(before[slot], after[slot]) && !same(after[slot], expected);
  });
}

/**
 * Audit binding health and Stage 2 drift.
 * @param {{doc: Values, schema: Schema, surfaces: Partial<Record<Surface, object>>,
 * overlays?: Partial<Record<Surface, object>>}} input
 * @returns {{ok: boolean, issues: Issue[]}}
 */
export function auditBindings({ doc, schema, surfaces, overlays = {} }) {
  if (!SURFACES.some((key) => surfaces[key])) throw new TypeError('Missing checkpoint');
  const fields = indexSchema(schema?.fields);
  /** @type {Issue[]} */ const issues = [];
  const roles = new Map();
  for (const surface of SURFACES) {
    const checkpoint = surfaces[surface], overlay = overlays[surface];
    if (overlay && !checkpoint) throw new TypeError(`${surface} overlay needs a checkpoint`);
    const prefix = `${surface}.stage2`;
    const key = (node, root) => node.path === root || node.id === null ? node.path.slice(root.length) : `id:${node.id}`;
    const target = new Map();
    for (const node of walk(overlay, prefix)) {
      const at = key(node, prefix);
      target.set(at, target.has(at) ? null : node);
    }
    const nextFields = overlay?.schema === undefined ? fields : indexSchema(overlay.schema?.fields);
    const nextDoc = overlay && Object.hasOwn(overlay, 'doc') ? overlay.doc : doc;
    for (const entry of walk(checkpoint, surface)) {
      const { block, id: blockId, path } = entry;
      const refs = references(entry);
      if (block.type === 'field-bound' && !refs.length) {
        issues.push({ code: 'binding-missing', surface, stage: 1, blockId, field: null,
          path: `${path}.binding`,
          actions: [picker(block, fields), { kind: 'create-field', fieldTypes: [...TYPES] }] });
      }
      const next = target.get(key(entry, surface));
      const candidates = next ? references(next) : [];
      for (const ref of refs) {
        const { field, path } = ref;
        const at = { surface, blockId, field, path };
        const report = (code, actions) => issues.push({ ...at, code, stage: 1, actions });
        auditRef(block, ref, doc, fields, report);
        if (!fieldPath(field)) continue;
        if (visible(ref.role)) {
          const scope = JSON.stringify([entry.parent, ref.role]);
          const first = roles.get(scope);
          if (!first) roles.set(scope, field);
          else if (first !== field) report('binding-role-conflict', [picker(block, fields, first), { kind: 'detach' }]);
        }
        if (!overlay) continue;
        const candidate = candidates.find((other) => other.field === field && (!ref.primary || other.primary));
        const type = fields.get(field)?.type, value = read(doc, field);
        let code;
        if (!candidate || (next.hidden && !entry.hidden)) code = 'overlay-binding-drop';
        else if (!sameType(type, nextFields.get(field)?.type) || !same(value, read(nextDoc, field))
          || (fitsRef(block, ref, type) && !fitsRef(next.block, candidate, type))
          || shadows(block, ref, next.block, candidate, value, type)) code = 'overlay-binding-shadow';
        if (code) issues.push({ ...at, code, stage: 2, path: candidate?.path ?? path,
          actions: [picker(block, fields, field)] });
      }
    }
  }
  return { ok: issues.length === 0, issues };
}
