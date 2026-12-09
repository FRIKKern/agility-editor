import { isRecord, projectBlock, projectSectionWithDoc, validateBindings } from '../model/binding.js';
import { copyData, IntentError, isDataRecord } from '../model/intent.js';
import { analyzeMailCompatibility, MAIL_STACK_WIDTH_PX } from '../ops/mail-compat.js';
import { renderMailHtml } from '../ops/mail-render.js';
import { MailTransformError, transformWebToMail, verifyMailIntegrity } from '../ops/mail-transform.js';
import { renderTuiArt } from '../ops/tui-art.js';
import { paneDestination } from '../ops/tui-destination.js';
import { paneList, renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { transformWebToTui, verifyTuiSurfaceIntegrity } from '../ops/tui-transform.js';
import { auditSurfaceParity } from './surface-parity.js';
import { buildWebSnapshot } from './web-snapshot.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../ops/mail-transform.js').BindingContext} BindingContext */
/** @typedef {ReturnType<typeof buildWebSnapshot>} Snapshot */
/** @typedef {ReturnType<typeof transformWebToMail>} Mail */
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
 *   findings: Finding[] }} EmailExport */
/** @typedef {{ ir: Terminal | null, frame: string | null,
 *   art: { id: string, result: ReturnType<typeof renderTuiArt> }[], findings: Finding[] }} TuiExport */

/** @param {string} code @param {string} path @param {string} message @returns {never} */
function refuse(code, path, message) {
  throw Object.assign(new TypeError(message), { code, path });
}

/** @param {unknown} error @param {string} code @param {string} path @returns {Finding[]} */
function failure(error, code, path) {
  if (error instanceof MailTransformError) return [error.finding];
  if (error instanceof IntentError) return error.findings;
  const detail = isRecord(error) ? error : {};
  return [{ code: typeof detail.code === 'string' ? detail.code : code,
    path: typeof detail.path === 'string' ? detail.path : path,
    message: error instanceof Error ? error.message : 'Export failed' }];
}

/** @param {Channels} channels @param {string} path */
function swatch(channels, path) {
  if (!Array.isArray(channels) || channels.length !== 3 ||
    !channels.every((value) => Number.isInteger(value) && value >= 0 && value <= 255)) {
    refuse('email-theme', path, 'Supply three integer channels from 0 to 255');
  }
  return '#' + channels.map((value) => value.toString(16).padStart(2, '0')).join('');
}

/** Package the validated stack as a self-contained message. Theme values come from the caller's tokens.
 * @param {string} stack @param {EmailTheme | undefined} theme
 */
function emailMessage(stack, theme) {
  let head = '';
  if (theme !== undefined) {
    const ink = swatch(theme?.ink, 'emailTheme.ink');
    const paper = swatch(theme?.paper, 'emailTheme.paper');
    const tag = 'style';
    head = '<meta name="color-scheme" content="light dark">' +
      `<${tag}>:root { --bark-mail-ink: ${ink}; --bark-mail-paper: ${paper}; }` +
      '@media (prefers-color-scheme: dark) {' +
      ' body { color: var(--bark-mail-ink); background-color: var(--bark-mail-paper); } }' + `</${tag}>`;
  }
  const open = `<!--[if mso]><table role="presentation" width="${MAIL_STACK_WIDTH_PX}"><tr><td><![endif]-->`;
  const close = '<!--[if mso]></td></tr></table><![endif]-->';
  return `<!doctype html><html><head>${head}</head><body>${open}${stack}${close}</body></html>`;
}

/** @param {Block} block */
function headingCopy(block) {
  return block.heading ?? block.text ?? block.content ?? block.label;
}

/** @param {Block} block */
function parityBlock(block) {
  return block.type === 'heading' ? { ...block, heading: headingCopy(block) } : block;
}

/** @param {unknown} value @returns {string} */
function textOf(value) {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(textOf).join('');
  if (!isRecord(value)) return '';
  if (Array.isArray(value.blocks)) return value.blocks.map(textOf).join(' ');
  return textOf(value.text ?? value.content);
}

/** @param {string | null} text */
const visible = (text) => /[^\s\p{Cc}\p{Bidi_Control}\p{Default_Ignorable_Code_Point}\p{Mark}]/u.test(text ?? '');

/** @param {Terminal['nodes'][number]} node */
function paneLabel({ block, title, fallback }) {
  if (title === '' || block.type === 'action') return title;
  const label = block.type === 'heading' ? headingCopy(block)
    : fallback ? fallback.caption ?? block.label
    : block.type === 'link' || block.type === 'button' ? block.label ?? block.text
    : block.text ?? block.content ?? block.heading ?? block.title;
  const text = textOf(label);
  return visible(text) ? text : title;
}

/** @param {Terminal} ir @param {TerminalOptions} options */
function renderArt(ir, { media = {}, artMode }) {
  if (!isDataRecord(media)) refuse('tui-media', 'tui.media', 'Media must be keyed by block ID');
  const panes = ir.nodes.filter(({ fallback }) => fallback);
  const ids = new Set(panes.map(({ id }) => id));
  for (const id of Object.keys(media)) {
    if (!ids.has(id)) refuse('tui-media', `tui.media.${id}`, 'Media input needs a projected media pane');
  }
  return panes.map(({ id, fallback, area: [top, left, bottom, right] }) => {
    const input = Object.hasOwn(media, id) ? media[id] : {};
    if (!isDataRecord(input)) refuse('tui-media', `tui.media.${id}`, 'Media input must be a record');
    const { pixels, focalBand } = input;
    const result = renderTuiArt({ pixels, focalBand, fallback }, {
      cols: right - left, rows: bottom - top, mode: artMode,
    });
    return { id, result };
  });
}

/**
 * Build all three Tier-1 exports from a placed Web section. Each surface exposes its artifact after its own
 * checks pass. A failed bundle keeps diagnostics and any independently valid artifacts. Supply the Email dark
 * theme as two channel triples. TUI rasters are optional, keyed by block ID; text cards remain.
 * @param {unknown} input @param {ExportOptions} [options]
 */
export function buildSurfaceExport(input, options = {}) {
  /** @type {WebExport} */ const web = { snapshot: null, findings: [] };
  /** @type {EmailExport} */ const email = { ir: null, html: null, compatibility: null, findings: [] };
  /** @type {TuiExport} */ const tui = { ir: null, frame: null, art: [], findings: [] };
  /** @type {{ email: Parity | null, tui: Parity | null }} */ const parity = { email: null, tui: null };
  const bundle = { web, email, tui, parity, ok: false };
  /** @type {Section} */ let section;
  /** @type {ExportOptions} */ let settings;
  const invalid = (path, message) => refuse('export-data', path, message);
  try {
    section = copyData(input, 'section', invalid);
    settings = copyData(options, 'options', invalid);
    if (!isDataRecord(settings)) refuse('export-options', 'options', 'Expected export options as a record');
    if (!section?.blocks?.length) refuse('empty-web', 'section.blocks', 'Export requires at least one Web block');
    web.snapshot = buildWebSnapshot(section, settings.webMetrics);
    if (section.blocks.some(({ type }) => type === 'section')) {
      web.snapshot = null;
      refuse('nested-section', 'section.blocks', 'Export takes one placed section of surface blocks');
    }
  } catch (error) {
    web.findings = failure(error, 'web-snapshot', 'section');
    return bundle;
  }

  const { doc = {}, schema = { type: 'page', fields: [] }, emailTheme, tui: terminal = {} } = settings;
  const context = { doc, schema };
  const refs = new Map(web.snapshot.frames.wide.blocks.map(({ id, boundFieldRefs }) => [id, boundFieldRefs]));
  const mailRefs = new Map();
  const source = { blocks: section.blocks.map(parityBlock) };

  try {
    const ir = transformWebToMail(section, context);
    const nodes = ir.chunks.flatMap(({ nodes }) => nodes);
    const projected = { blocks: nodes.map(({ id, sourceType, content }) =>
      parityBlock(projectBlock({ ...content, id, type: sourceType }, doc))) };
    parity.email = auditSurfaceParity(source, 'mail', projected, { schema });
    email.findings = verifyMailIntegrity(section, ir, context).findings;
    for (const [index, { id, boundFieldRefs }] of ir.ledger.entries.entries()) {
      mailRefs.set(id, boundFieldRefs);
      if (refs.get(id)?.some((ref) => !boundFieldRefs.includes(ref))) {
        email.findings.push({ code: 'mail-field-coverage', path: `entries[${index}]`,
          message: 'The email ledger must carry every Web field reference for this block' });
      }
    }
    if (parity.email.ok && !email.findings.length) {
      const stack = renderMailHtml(nodes, { expectedSpec: ir.ledger, sectionId: ir.id });
      const html = emailMessage(stack, emailTheme);
      email.compatibility = analyzeMailCompatibility(html);
      if (email.compatibility.ok) Object.assign(email, { ir, html });
    }
  } catch (error) {
    email.findings.push(...failure(error, 'email-export', 'email'));
  }

  try {
    if (!isDataRecord(terminal)) refuse('tui-options', 'tui', 'Expected terminal options as a record');
    if (!isDataRecord(doc) || !isDataRecord(schema) || !Array.isArray(schema.fields)) {
      refuse('tui-schema', 'schema', 'Expected document values and a field schema');
    }
    tui.findings = validateBindings(section, doc, schema);
    if (!tui.findings.length) {
      const ir = transformWebToTui(projectSectionWithDoc(section, doc), terminal);
      const projected = { blocks: ir.nodes.map(({ block, fallback }) => parityBlock({ ...block,
        ...(fallback && { fallback: visible(fallback.alt) ? fallback.alt : textOf(fallback.caption) }),
      })) };
      parity.tui = auditSurfaceParity(source, 'tui', projected, { schema });
      tui.findings = verifyTuiSurfaceIntegrity(ir);
      const panes = ir.nodes.map((node, index) => {
        const { id, fallback } = node;
        const keys = [...new Set([...(refs.get(id) ?? []), ...(mailRefs.get(id) ?? [])])];
        if (keys.length > 1) tui.findings.push({ code: 'tui-field-coverage', path: `nodes[${index}]`,
          message: 'The terminal pane can display one field reference' });
        return { ...node, title: paneLabel(node), fieldKey: node.fieldKey ?? keys[0],
          fallback: fallback && { ...fallback, caption: textOf(fallback.caption) } };
      });
      if (parity.tui.ok && !tui.findings.length) {
        const opts = { cols: ir.cols, focusId: terminal.focusId, sectionId: section.id, fields: schema.fields };
        const frame = renderTuiFrame(panes, opts);
        const blocks = panes.map((pane) => {
          const { id, type, fieldKey, title: label, fallback } = pane;
          return { id, type, fieldKey, label, destination: paneDestination(pane, section.id), list: paneList(pane),
            figure: Boolean(fallback), alt: visible(fallback?.alt) ? fallback.alt : fallback?.caption };
        });
        tui.findings = validateTuiFrame(frame, ir.cols, { ...opts, blocks });
        if (!tui.findings.length) Object.assign(tui, { ir, frame, art: renderArt(ir, terminal) });
      }
    }
  } catch (error) {
    tui.findings.push(...failure(error, 'tui-export', 'tui'));
  }

  bundle.ok = email.html !== null && tui.frame !== null;
  return bundle;
}
