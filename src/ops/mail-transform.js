import { isDataRecord } from '../model/intent.js';
import { displayBlock } from '../model/bound-display.js';
import { readerBlock } from '../model/plain-block.js';
import { mailLayout } from './mail-columns.js';
import { field, MailTransformError, refuse } from './mail-context.js';
import { readContext } from './mail-transform-context.js';
import { mailNode, stack } from './mail-transform-node.js';
import { append, cloneSpent, newReader, put, spendOutput, STEPS } from './mail-transform-budget.js';
import { readArg } from './mail-transform-read.js';
import { verifyMail } from './mail-transform-verify.js';

export { MailTransformError };

/** @import { BindingBlock, DocSchema, DocValues, FieldSchema } from '../model/binding.js' */
/** @import { AuthorIntent } from '../model/intent.js' */
/** @import { Finding } from '../model/types.js' */
/** @typedef {import('./mail-context.js').BindingContext} BindingContext */
/** @typedef {import('./mail-transform-node.js').MailNode} MailNode */
/** @typedef {import('./mail-transform-node.js').Chunk} Chunk */
/** @typedef {import('./mail-transform-budget.js').Reader} Reader */

// Every argument of a call is read once by one reader (mail-transform-read.js) into own copies, which are read here
// by own key only, on built-ins taken at load: nothing planted on a prototype, no replaced built-in and no getter
// decides a node, a chunk, a loss or an integrity finding.
const apply = Reflect.apply, construct = Reflect.construct, ownKeys = Reflect.ownKeys, isArray = Array.isArray;
const trim = String.prototype.trim, SavedSet = Set;
const setHas = SavedSet.prototype.has, setAdd = SavedSet.prototype.add;

/** Runs one public call with a fresh reader. Its tokens never leave: past the budget, wherever it ran out, the call
 * is refused at `section`.
 * @template T @param {(reader: Reader) => T} body @returns {T} */
function withReader(body) {
  const reader = newReader();
  try {
    return body(reader);
  } catch (error) {
    if (error === reader.stop) refuse('mail-data', 'section', `needs more than ${STEPS} read steps`);
    if (error === reader.unreadable) refuse('mail-data', 'section', 'expected JSON data that can be read');
    throw error;
  }
}

/** A type with no row of its own as its words, with the document's values in them. A film is left out, as the ledger
 * says. @param {any} block @param {DocValues} [doc] */
export function sent(block, doc) {
  const type = field(block, 'type'), next = type === 'video' ? block : readerBlock(block);
  return field(next, 'type') === type ? next : readerBlock(displayBlock(block, doc));
}

/** The section as one mail table, refused with a MailTransformError. `context` is read once: null or none is no
 * document, and its `doc` and `schema` must be own data properties.
 * @param {unknown} section @param {BindingContext | null} [context] */
export function transformWebToMail(section, context) {
  return withReader((reader) => mailOf(reader, section, context).mail);
}

/** The mail table and the bound context it was made from. @param {Reader} reader @param {unknown} section
 * @param {unknown} context */
function mailOf(reader, section, context) {
  const web = readArg(reader, section, 'section');
  const id = field(web, 'id'), blocks = /** @type {unknown[]} */ (field(web, 'blocks'));
  if (field(web, 'type') !== 'section' || typeof id !== 'string' || !apply(trim, id, []) ||
    !apply(isArray, undefined, [blocks]) || !blocks.length)
    refuse('mail-section', 'section', 'expected a section with an id and at least one block');
  const layout = field(web, 'layout');
  /** @type {Record<string, unknown>} */ const sectionData = {};
  const keys = apply(ownKeys, undefined, [web]);
  for (let i = 0; i < keys.length; i++) {
    const key = /** @type {string} */ (keys[i]);
    if (key !== 'id' && key !== 'type' && key !== 'blocks' && key !== 'layout') put(sectionData, key, field(web, key));
  }
  const state = readContext(reader, context);
  const ids = construct(SavedSet, []);
  /** @type {{ path: string, blockId: string, reason: string }[]} */ const omissions = [];
  /** @type {MailNode[]} */ const nodes = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = sent(blocks[i], state.doc), path = `section.blocks[${i}]`;
    const blockId = field(block, 'id'), type = field(block, 'type');
    if (!isDataRecord(block) || typeof blockId !== 'string' || !apply(trim, blockId, []) ||
      apply(setHas, ids, [blockId])) refuse('mail-block-id', path, 'each block needs a unique id');
    apply(setAdd, ids, [blockId]);
    if (typeof type !== 'string' || !apply(trim, type, [])) refuse('mail-block-shape', path, 'missing block type');
    const node = mailNode(reader, /** @type {BindingBlock} */ (block), state, path);
    if (typeof node !== 'string') append(nodes, node);
    else append(omissions, { path: 'blocks', blockId, reason: node });
  }
  const chunks = stack(reader, nodes);
  const laid = mailLayout({ layout, blocks: nodes }, chunks);
  /** @type {(typeof omissions[number] | ReturnType<typeof mailLayout>['losses'][number])[]} */ const losses = [];
  appendAll(losses, omissions);
  appendAll(losses, field(laid, 'losses'));
  /** @type {object[]} */ const entries = [];
  for (let i = 0; i < chunks.length; i++) {
    for (let j = 0; j < chunks[i].nodes.length; j++) {
      const node = chunks[i].nodes[j], fallback = field(node, 'fallback');
      /** @type {string[]} */ const boundFieldRefs = [];
      const bound = node.boundFields;
      for (let k = 0; k < bound.length; k++) append(boundFieldRefs, field(bound[k].field, 'name'));
      const intent = cloneSpent(reader, node.intent);
      append(entries, { id: node.id, sourceType: node.sourceType, type: node.type, intent,
        boundFieldRefs, ...(fallback && { fallback: cloneSpent(reader, fallback) }) });
    }
  }
  const ledger = { losses, entries };
  const mail = { id, type: 'table', frame: 'mail', columns: field(laid, 'columns'), bands: field(laid, 'bands'),
    responsive: true, sectionData, chunks, ledger };
  // The table is spent as a candidate read of it would be, so a table that fits can always be checked.
  spendOutput(reader, mail);
  return { mail, state };
}

/** @template T @param {T[]} list @param {unknown} more */
function appendAll(list, more) {
  for (let i = 0; apply(isArray, undefined, [more]) && i < /** @type {unknown[]} */ (more).length; i++) {
    append(list, /** @type {unknown[]} */ (more)[i]);
  }
}

/** Whether `mail` is the table `section` makes. `context` is read once, as transformWebToMail reads it, and block
 * names come from the copy it made. @param {unknown} section @param {unknown} mail
 * @param {BindingContext | null} [context] */
export function verifyMailIntegrity(section, mail, context) {
  return withReader((reader) => {
    const { mail: expected, state } = mailOf(reader, section, context);
    // The candidate gets an allowance of its own: what the table spent fits within it, so the table's own output
    // always reads back.
    reader.limit += STEPS;
    let actual;
    try {
      actual = readArg(reader, mail, 'mail');
    } catch (error) {
      if (!(error instanceof MailTransformError)) throw error;
      return { ok: false, findings: [error.finding] };
    }
    return verifyMail(actual, expected, state);
  });
}
