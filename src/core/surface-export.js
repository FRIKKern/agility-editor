// The three Tier-1 exports, built from one placed Web section, beside page code that may replace an Array, String,
// Map, Set or Object member: the section and options are copied once per call as own data (surface-export-read.js),
// and every built-in this file uses is taken at load (surface-export-parts.js). Lists are walked by index with their
// length checked first, and what the other modules return is read only as own fields.
import { projectBlock, projectSectionWithDoc, validateBindings } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { analyzeMailCompatibility } from '../ops/mail-compat.js';
import { renderMailArticle } from '../ops/mail-render.js';
import { readableValues, sent, verifyMailIntegrity } from '../ops/mail-transform.js';
import { mediaStandIn, paneDetail, paneExpectation, renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { transformWebToTui, verifyTuiSurfaceIntegrity } from '../ops/tui-transform.js';
import { auditSurfaceParity } from './surface-parity.js';
import { buildWebSnapshot } from './web-snapshot.js';
import { planMailPreview } from './mail-preview.js';
import { exportReader } from './surface-export-read.js';
import { add, each, emailMessage, failure, has, holds, keep, keyed, listed, lookup, newMap, newSet, own, paneLabel,
  parityBlock, push, refuse, renderArt, textReader } from './surface-export-parts.js';

/** @import { Section, Finding } from '../model/types.js' */
/** @import { BindingContext } from '../ops/mail-transform.js' */
/** @import { renderTuiArt } from '../ops/tui-art.js' */
/** @import { BindingBlock as Block } from '../model/binding.js' */
/** @typedef {ReturnType<typeof buildWebSnapshot>} Snapshot */
/** @typedef {import('./mail-preview.js').Mail} Mail */
/** @typedef {ReturnType<typeof transformWebToTui>} Terminal */
/** @typedef {ReturnType<typeof auditSurfaceParity>} Parity */
/** @typedef {Parameters<typeof renderTuiArt>[0]} ArtInput */
/** @typedef {Parameters<typeof renderTuiArt>[1]['mode']} ArtMode */
/** @typedef {NonNullable<Parameters<typeof transformWebToTui>[1]> & {
 *   focusId?: string, artMode?: ArtMode, media?: Record<string, Pick<ArtInput, 'pixels' | 'focalBand'>>
 * }} TerminalOptions */
/** @typedef {readonly [number, number, number]} Channels */
/** @typedef {{ ink: Channels, paper: Channels }} EmailTheme */
/** @typedef {BindingContext & { webMetrics?: Parameters<typeof buildWebSnapshot>[1],
 *   emailTheme?: EmailTheme, tui?: TerminalOptions }} ExportOptions */
/** @typedef {{ snapshot: Snapshot | null, findings: Finding[] }} WebExport */
/** @typedef {{ ir: Mail | null, html: string | null, compatibility: ReturnType<typeof analyzeMailCompatibility> | null,
 *   attachments?: import('../ops/mail-attachments.js').Attachment[], findings: Finding[] }} EmailExport */
/** @typedef {{ ir: Terminal | null, frame: string | null,
 *   art: { id: string, result: ReturnType<typeof renderTuiArt> }[], findings: Finding[] }} TuiExport */

// Build and check each Tier-1 export from the same placed Web section.
/** @param {unknown} input @param {ExportOptions} [options] */
export function buildSurfaceExport(input, options = {}) {
  /** @type {WebExport} */ const web = { snapshot: null, findings: [] };
  /** @type {EmailExport} */ const email = { ir: null, html: null, compatibility: null, findings: [] };
  /** @type {TuiExport} */ const tui = { ir: null, frame: null, art: [], findings: [] };
  /** @type {{ email: Parity | null, tui: Parity | null }} */ const parity = { email: null, tui: null };
  const bundle = { web, email, tui, parity, ok: false };
  /** The blocks sent as words, which a field has filled by then. */
  const plain = newSet();
  /** @type {Section} */ let section;
  /** @type {ExportOptions} */ let settings;
  /** @type {import('./surface-export-read.js').Invalid} */
  const invalid = (path, message) => refuse('export-data', path, message);
  // One reader for the call: a value shared by the section and the options is read once.
  const reader = exportReader(invalid);
  try {
    section = /** @type {Section} */ (reader.copy(input, 'section'));
    settings = /** @type {ExportOptions} */ (reader.copy(options, 'options'));
    if (!isDataRecord(settings)) refuse('export-options', 'options', 'Expected export options as a record');
    const blocks = own(section, 'blocks');
    if (!listed(blocks) || !blocks.length) {
      refuse('empty-web', 'section.blocks', 'Export requires at least one Web block');
    }
    web.snapshot = buildWebSnapshot(section, settings.webMetrics);
    if (keep(blocks, (block) => own(block, 'type') === 'section').length) {
      web.snapshot = null;
      refuse('nested-section', 'section.blocks', 'Export takes one placed section of surface blocks');
    }
    // Both text surfaces send a type they do not draw as its words. A video is left out of both.
    const doc = isDataRecord(settings.doc) ? readableValues(settings.doc) : settings.doc ?? {};
    section = { ...section, blocks: each(section.blocks, (block) => {
      const next = sent(block, isDataRecord(doc) ? /** @type {any} */ (doc) : {});
      if (own(next, 'type') !== own(block, 'type') || !own(next, 'binding')) add(plain, own(block, 'id'));
      return next;
    }) };
  } catch (error) {
    web.findings = failure(error, 'web-snapshot', 'section');
    return bundle;
  }

  // A default fills only an option left out: an explicit null is passed on, to be refused as before.
  const doc = settings.doc === undefined ? {} : readableValues(settings.doc);
  const schema = settings.schema === undefined ? { type: 'page', fields: [] } : settings.schema;
  const emailTheme = settings.emailTheme, terminal = settings.tui === undefined ? {} : settings.tui;
  const context = { doc, schema }, textOf = textReader();
  /** @type {Map<unknown, unknown>} */ const refs = newMap(), mailRefs = newMap();
  const wide = web.snapshot.frames.wide.blocks;
  for (let i = 0; i < wide.length; i++) {
    if (!has(plain, wide[i].id)) keyed(refs, wide[i].id, own(wide[i], 'boundFieldRefs'));
  }
  const source = { blocks: each(section.blocks, parityBlock) };

  try {
    const { mail: ir, envelope } = planMailPreview(section, context).checkpoint;
    /** @type {Mail['chunks'][number]['nodes']} */ const nodes = [];
    for (let i = 0; i < ir.chunks.length; i++) {
      const part = ir.chunks[i].nodes;
      for (let j = 0; j < part.length; j++) push(nodes, part[j]);
    }
    const projected = { blocks: each(nodes, ({ id, sourceType, content }) =>
      parityBlock(projectBlock({ ...content, id, type: sourceType }, doc))) };
    const omitted = newSet(), losses = ir.ledger.losses;
    for (let i = 0; i < losses.length; i++) if (losses[i].path === 'blocks') add(omitted, losses[i].blockId);
    const shown = { blocks: keep(source.blocks, (block) => !has(omitted, block.id)) };
    if (nodes.length) parity.email = auditSurfaceParity(shown, 'mail', projected, { schema });
    email.findings = verifyMailIntegrity(section, ir, context).findings;
    const entries = ir.ledger.entries;
    for (let index = 0; index < entries.length; index++) {
      const id = entries[index].id, boundFieldRefs = own(entries[index], 'boundFieldRefs'), seen = lookup(refs, id);
      keyed(mailRefs, id, boundFieldRefs);
      if (listed(seen) && keep(seen, (ref) => !holds(boundFieldRefs, ref)).length) {
        push(email.findings, { code: 'mail-field-coverage', path: `entries[${index}]`,
          message: 'The email ledger must carry every Web field reference for this block' });
      }
    }
    if (parity.email?.ok && !email.findings.length) {
      const article = renderMailArticle(nodes, { expectedSpec: ir.ledger, sectionId: ir.id, bands: ir.bands,
        degradeAnchors: true, pageUrl: section.pageUrl });
      const html = emailMessage(envelope.preheader.html + article.html, emailTheme);
      email.compatibility = analyzeMailCompatibility(html);
      if (email.compatibility.ok) {
        email.ir = ir;
        email.html = html;
        if (article.attachments.length) email.attachments = article.attachments;
      }
    }
  } catch (error) {
    const found = failure(error, 'email-export', 'email');
    for (let i = 0; i < found.length; i++) push(email.findings, found[i]);
  }

  try {
    if (!isDataRecord(terminal)) refuse('tui-options', 'tui', 'Expected terminal options as a record');
    if (!isDataRecord(doc) || !isDataRecord(schema) || !listed(schema.fields)) {
      refuse('tui-schema', 'schema', 'Expected document values and a field schema');
    }
    tui.findings = validateBindings(section, doc, schema);
    if (!tui.findings.length) {
      // A video is left out, as in the Terminal preview: a terminal can't play it.
      /** @param {Block} block */
      const playable = (block) => own(block, 'type') !== 'video';
      const kept = keep(section.blocks, playable), shown = keep(source.blocks, playable);
      const ir = transformWebToTui(projectSectionWithDoc({ ...section, blocks: kept }, doc), terminal);
      tui.findings = verifyTuiSurfaceIntegrity(ir);
      const panes = each(ir.nodes, (node, index) => {
        const fallback = /** @type {typeof node.fallback} */ (own(node, 'fallback')), seen = newSet();
        /** @type {string[]} */ const keys = [];
        const lists = [lookup(refs, node.id), lookup(mailRefs, node.id)];
        for (let k = 0; k < 2; k++) {
          const list = lists[k];
          for (let i = 0; listed(list) && i < list.length; i++) {
            if (!has(seen, list[i])) { add(seen, list[i]); push(keys, list[i]); }
          }
        }
        if (keys.length > 1) push(tui.findings, { code: 'tui-field-coverage', path: `nodes[${index}]`,
          message: 'The terminal pane can display one field reference' });
        // keys[0] only when there is one: an index past the length would ask Array.prototype.
        const first = keys.length ? keys[0] : undefined;
        const fieldKey = /** @type {string | undefined} */ (own(node, 'fieldKey')) ?? first;
        return { ...node, title: /** @type {string} */ (paneLabel(node, textOf)), fieldKey,
          fallback: fallback && { ...fallback, caption: textOf(own(fallback, 'caption')) } };
      });
      // A media pane's fallback is the stand-in the frame draws ("no description" for no alt).
      const alts = each(panes, (pane) => pane.fallback ? mediaStandIn(pane) : undefined);
      const projected = each(panes, (pane, i) => parityBlock({ ...pane.block, ...(alts[i] && { fallback: alts[i] }) }));
      parity.tui = auditSurfaceParity({ blocks: shown }, 'tui', { blocks: projected }, { schema });
      if (parity.tui.ok && !tui.findings.length) {
        const focusId = /** @type {string | undefined} */ (own(terminal, 'focusId'));
        const opts = { cols: ir.cols, focusId, sectionId: section.id, fields: schema.fields };
        const frame = renderTuiFrame(panes, opts);
        const blocks = each(panes, (pane, i) => ({ ...paneExpectation(pane, section.id), label: pane.title,
          figure: !!pane.fallback, detail: paneDetail(pane), alt: alts[i] }));
        tui.findings = validateTuiFrame(frame, ir.cols, { ...opts, blocks });
        if (!tui.findings.length) {
          // The art is made first: a media refusal leaves the frame unset.
          const art = renderArt(ir.nodes, terminal);
          tui.ir = ir;
          tui.frame = frame;
          tui.art = art;
        }
      }
    }
  } catch (error) {
    const found = failure(error, 'tui-export', 'tui');
    for (let i = 0; i < found.length; i++) push(tui.findings, found[i]);
  }

  bundle.ok = email.html !== null && tui.frame !== null;
  return bundle;
}
