import { BUTTON_FILL } from './mail-cells.js';
import { analyzeMailCompatibility, MAIL_STACK_WIDTH_PX } from './mail-compat.js';
import { appendAll, holds, push, put, reader, UNREADABLE } from './mail-matrix-read.js';
import { svgImages } from './mail-svg.js';

const CLIENTS = /** @type {const} */ (['apple-mail', 'gmail-web', 'gmail-mobile', 'outlook-desktop', 'fastmail']);

/** @typedef {(typeof CLIENTS)[number]} Client */
/** @typedef {'native' | 'degraded' | 'fallback' | 'unsupported'} Support */
/** @typedef {import('../model/types.js').Finding & {
 *   client: Client | 'all', feature?: Feature, blockId?: string, recommendation?: string
 * }} Diagnostic */

// Stage 1 assumes classic Outlook for Windows and includes non-Google accounts in Gmail mobile.
/** @satisfies {Record<string, { status: [Support, Support, Support, Support, Support], recommendation: string }>} */
const FEATURES = {
  'custom-fonts': {
    status: ['native', 'fallback', 'fallback', 'fallback', 'fallback'],
    recommendation: 'Use a system typeface with a generic fallback family.',
  },
  'responsive-media-queries': {
    status: ['native', 'native', 'degraded', 'fallback', 'native'],
    recommendation: 'Use a fluid single-column table that reads correctly without media queries.',
  },
  'mso-vml': {
    status: ['fallback', 'fallback', 'fallback', 'native', 'fallback'],
    recommendation: 'Keep VML in MSO conditionals and provide equivalent content in ordinary HTML.',
  },
  'mso-conditional-wrappers': {
    status: ['fallback', 'fallback', 'fallback', 'native', 'fallback'],
    recommendation: 'Keep the fluid content table outside the MSO-only wrapper comments.',
  },
  'rounded-borders': {
    status: ['native', 'native', 'native', 'degraded', 'native'],
    recommendation: 'Allow square corners and keep labels readable without clipping or rounded borders.',
  },
  'dark-mode-token-switching': {
    status: ['native', 'fallback', 'fallback', 'fallback', 'fallback'],
    recommendation: 'Inline resolved defaults for both text and its backdrop without relying on token switching.',
  },
  'background-images': {
    status: ['native', 'native', 'degraded', 'fallback', 'native'],
    recommendation: 'Use a solid token-backed backdrop and move informative imagery to an inline image with alt text.',
  },
  // A button's fill is a system colour pair (mail-cells.js). Apple Mail and Fastmail draw it in a browser engine;
  // Gmail's style filter and Outlook's Word engine are not known to keep it, so the button may stay outlined there.
  'filled-buttons': {
    status: ['native', 'fallback', 'fallback', 'fallback', 'native'],
    recommendation: 'Where the app drops the fill, the button keeps its 2px outline and words in the text colour.',
  },
  // Gmail and Outlook do not draw an SVG image (mail-svg.js finds them in the email's HTML).
  'svg-images': {
    status: ['native', 'unsupported', 'unsupported', 'unsupported', 'native'],
    recommendation: 'These apps show the alt text in its place. Use a PNG or JPEG image to show it everywhere.',
  },
  'interactive-widgets': {
    status: ['unsupported', 'unsupported', 'unsupported', 'unsupported', 'unsupported'],
    recommendation: 'Replace the widget with a static summary and a labelled link to the interaction.',
  },
};

/** @typedef {keyof typeof FEATURES} Feature */
/** @typedef {{ feature: Feature, path: string, blockId?: string }} FeatureUse */
/** @typedef {{ client: Client, capabilities: Record<Feature, Support>,
 *   features: (FeatureUse & { status: Support })[] }} ClientReport */
/** @typedef {ReturnType<typeof reader>} Reader */
/** @typedef {(code: string, path: string, message: string) => void} Blocker */

const featureNames = /** @type {Feature[]} */ (Object.keys(FEATURES));
const apply = Reflect.apply, hasOwn = Object.hasOwn, create = Object.create;
const trim = String.prototype.trim, includes = String.prototype.includes;

/** @param {Reader} read @param {unknown} features @param {number} depth @param {string} path @param {Blocker} block
 * @param {string} [blockId] @returns {FeatureUse[]}
 */
function collectFeatures(read, features, depth, path, block, blockId) {
  if (features === undefined) return [];
  const list = read.list(features, depth);
  if (!list) {
    block('mail-feature-list', path, 'Expected a list of email feature names.');
    return [];
  }
  /** @type {FeatureUse[]} */ const uses = [];
  if (list.gap >= 0) {
    block('mail-feature', `${path}[${list.gap}]`, 'Unknown email feature.');
    return uses;
  }
  /** @type {Record<string, true>} */ const seen = create(null);
  for (let index = 0; index < list.length; index++) {
    const feature = list.items[index];
    const at = `${path}[${index}]`;
    if (typeof feature !== 'string' || !apply(hasOwn, undefined, [FEATURES, feature])) {
      block('mail-feature', at, 'Unknown email feature.');
      continue;
    }
    const name = /** @type {Feature} */ (feature);
    if (seen[name] === true) continue;
    put(seen, name, true);
    push(uses, blockId === undefined ? { feature: name, path: at } : { feature: name, path: at, blockId });
  }
  return uses;
}

/** @param {Reader} read @param {unknown} blocks @param {Blocker} block @returns {FeatureUse[]} */
function collectBlockFeatures(read, blocks, block) {
  if (blocks === undefined) return [];
  const list = read.list(blocks, 1);
  if (!list) {
    block('mail-block-list', 'blocks', 'Expected an ordered list of email blocks.');
    return [];
  }
  /** @type {Record<string, true>} */ const ids = create(null);
  /** @type {FeatureUse[]} */ const uses = [];
  if (list.gap >= 0) {
    block('mail-block-id', `blocks[${list.gap}]`, 'Each email block needs a unique ID.');
    return uses;
  }
  for (let index = 0; index < list.length; index++) {
    const path = `blocks[${index}]`;
    const entry = list.items[index];
    const record = read.record(entry) ? /** @type {object} */ (entry) : null;
    const id = record && read.field(record, 'id', 3);
    if (!record || typeof id !== 'string' || !apply(trim, id, []) || ids[id] === true) {
      block('mail-block-id', path, 'Each email block needs a unique ID.');
      continue;
    }
    put(ids, id, true);
    appendAll(uses, collectFeatures(read, read.field(record, 'features', 3), 3, `${path}.features`, block, id));
  }
  return uses;
}

/** @param {Client} client @param {number} index @param {FeatureUse[]} uses @returns {ClientReport} */
function clientReport(client, index, uses) {
  const capabilities = /** @type {Record<Feature, Support>} */ ({});
  for (let i = 0; i < featureNames.length; i++) {
    put(capabilities, featureNames[i], FEATURES[featureNames[i]].status[index]);
  }
  /** @type {ClientReport['features']} */ const features = [];
  for (let i = 0; i < uses.length; i++) push(features, { ...uses[i], status: capabilities[uses[i].feature] });
  return { client, capabilities, features };
}

const compatibilityRecommendations = /** @type {Record<string, string>} */ ({
  __proto__: null,
  'mail-html': 'Provide balanced Tier-1 email HTML.',
  'gmail-clip': 'Reduce the UTF-8 size of the final HTML to the Gmail clip budget.',
  'outlook-mso-wrap': `Use a one-cell MSO wrapper with a fixed width of at most ${MAIL_STACK_WIDTH_PX}px.`,
  'apple-mail-dark-tokens': 'Declare both schemes and pair resolved tokens for text and its backdrop.',
  'mail-safe-stack': `Use a fluid single-column table capped at ${MAIL_STACK_WIDTH_PX}px.`,
});

/**
 * Evaluate a Stage 1 checkpoint. Supply its emitted HTML and the message-wide or per-block features it proposes
 * as lists of the names in the capability matrix. Each block declaration needs its model ID.
 * Findings for degraded or fallback features are warnings. Unsupported features and HTML guardrail failures
 * block the checkpoint. Apple Mail's dark-token check applies as a warning when that feature is requested.
 * @param {unknown} input A record with html, optional surface ('email' or 'mail'), features and blocks.
 */
export function evaluateMailMatrix(input) {
  const read = reader();
  try {
    return evaluate(read, input);
  } catch (error) {
    if (!read.stopped(error)) throw error;
    return refused([{ client: 'all', code: 'mail-matrix-input', path: 'input', message: read.why() }], []);
  }
}

/** @param {Diagnostic[]} blockers @param {Diagnostic[]} warnings */
const refused = (blockers, warnings) => ({ ok: false, surface: null, stackWidthLimitPx: MAIL_STACK_WIDTH_PX,
  gmail: null, clients: [], blockers, warnings });

/** @param {Reader} read @param {unknown} input */
function evaluate(read, input) {
  /** @type {Diagnostic[]} */ const blockers = [];
  /** @type {Diagnostic[]} */ const warnings = [];
  /** @type {Blocker} */ const block = (code, path, message) => {
    push(blockers, { client: 'all', code, path, message });
  };
  read.visit(0);
  const checkpoint = read.record(input) ? /** @type {object} */ (input) : null;
  const surface = checkpoint && read.field(checkpoint, 'surface', 1);
  if (!checkpoint || surface === UNREADABLE) {
    block('mail-matrix-input', 'input', 'Expected a Stage 1 email checkpoint record.');
  } else if (surface !== undefined && surface !== 'mail' && surface !== 'email') {
    block('mail-surface', 'surface', 'Expected the email surface.');
  }
  if (!checkpoint || blockers.length) return refused(blockers, warnings);

  /** @type {FeatureUse[]} */ const uses = [];
  // A trap that throws on the checkpoint's own key leaves no checkpoint to evaluate.
  /** @param {unknown} value */
  const known = (value) => value === UNREADABLE ? read.halt('Expected a Stage 1 email checkpoint record.') : value;
  appendAll(uses, collectFeatures(read, known(read.field(checkpoint, 'features', 1)), 1, 'features', block));
  appendAll(uses, collectBlockFeatures(read, known(read.field(checkpoint, 'blocks', 1)), block));
  const field = known(read.field(checkpoint, 'html', 1));
  // Only a string is mail HTML; anything else reads the same to the checks as no HTML at all.
  const html = typeof field === 'string' ? field : undefined;
  // The email's own HTML says when it fills a button, so no block has to declare it.
  const fills = html !== undefined && apply(includes, html, [BUTTON_FILL]);
  if (fills && !holds(uses, 'feature', 'filled-buttons')) push(uses, { feature: 'filled-buttons', path: 'html' });
  const svgs = svgImages(html);
  for (let i = 0; i < svgs.length; i++) push(uses, { feature: 'svg-images', path: 'html', blockId: svgs[i] });
  const { gmail, findings } = analyzeMailCompatibility(html);
  const dark = holds(uses, 'feature', 'dark-mode-token-switching');
  for (let i = 0; i < findings.length; i++) {
    const { client, ...finding } = findings[i];
    const recommendation = compatibilityRecommendations[finding.code];
    if (client === 'gmail') {
      push(blockers, { ...finding, client: 'gmail-web', recommendation });
      push(blockers, { ...finding, client: 'gmail-mobile', recommendation });
    } else if (client === 'outlook') {
      push(blockers, { ...finding, client: 'outlook-desktop', recommendation });
    } else if (client === 'all') {
      push(blockers, { ...finding, client, recommendation });
    } else if (client === 'apple-mail' && dark) {
      push(warnings, { ...finding, client, recommendation });
    }
  }

  /** @type {ClientReport[]} */ const clients = [];
  for (let index = 0; index < CLIENTS.length; index++) {
    const report = clientReport(CLIENTS[index], index, uses);
    push(clients, report);
    for (let i = 0; i < report.features.length; i++) {
      const { status, ...use } = report.features[i];
      if (status === 'native') continue;
      push(status === 'unsupported' ? blockers : warnings, {
        ...use, client: report.client, code: `mail-feature-${status}`,
        message: `${report.client} requires an alternative for ${use.feature}.`,
        recommendation: FEATURES[use.feature].recommendation,
      });
    }
  }
  return { ok: blockers.length === 0, surface: /** @type {const} */ ('email'), stackWidthLimitPx: MAIL_STACK_WIDTH_PX,
    gmail, clients, blockers, warnings };
}
