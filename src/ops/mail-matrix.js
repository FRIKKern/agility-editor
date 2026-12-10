import { isDataRecord } from '../model/intent.js';
import { BUTTON_FILL } from './mail-cells.js';
import { analyzeMailCompatibility, MAIL_STACK_WIDTH_PX } from './mail-compat.js';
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
/** @typedef {(code: string, path: string, message: string) => void} Blocker */

const featureNames = /** @type {Feature[]} */ (Object.keys(FEATURES));
const ACCESSOR = Symbol('accessor');

/** @param {object} record @param {string | number} key @returns {unknown} */
function ownValue(record, key) {
  const slot = Object.getOwnPropertyDescriptor(record, key);
  if (!slot) return undefined;
  return Object.hasOwn(slot, 'value') ? slot.value : ACCESSOR;
}

/** @param {unknown} features @param {string} path @param {Blocker} block @param {string} [blockId]
 * @returns {FeatureUse[]}
 */
function collectFeatures(features, path, block, blockId) {
  if (features === undefined) return [];
  if (!Array.isArray(features)) {
    block('mail-feature-list', path, 'Expected a list of email feature names.');
    return [];
  }
  /** @type {Set<Feature>} */ const seen = new Set();
  /** @type {FeatureUse[]} */ const uses = [];
  for (let index = 0; index < features.length; index++) {
    const feature = ownValue(features, index);
    const at = `${path}[${index}]`;
    if (typeof feature !== 'string' || !Object.hasOwn(FEATURES, feature)) {
      block('mail-feature', at, 'Unknown email feature.');
      continue;
    }
    const name = /** @type {Feature} */ (feature);
    if (seen.has(name)) continue;
    seen.add(name);
    uses.push({ feature: name, path: at, ...(blockId === undefined ? {} : { blockId }) });
  }
  return uses;
}

/** @param {unknown} blocks @param {Blocker} block @returns {FeatureUse[]} */
function collectBlockFeatures(blocks, block) {
  if (blocks === undefined) return [];
  if (!Array.isArray(blocks)) {
    block('mail-block-list', 'blocks', 'Expected an ordered list of email blocks.');
    return [];
  }
  const ids = new Set();
  /** @type {FeatureUse[]} */ const uses = [];
  for (let index = 0; index < blocks.length; index++) {
    const path = `blocks[${index}]`;
    const entry = ownValue(blocks, index);
    const record = isDataRecord(entry) ? entry : null;
    const id = record && ownValue(record, 'id');
    if (!record || typeof id !== 'string' || !id.trim() || ids.has(id)) {
      block('mail-block-id', path, 'Each email block needs a unique ID.');
      continue;
    }
    ids.add(id);
    for (const use of collectFeatures(ownValue(record, 'features'), `${path}.features`, block, id)) uses.push(use);
  }
  return uses;
}

/** @param {Client} client @param {number} index @param {FeatureUse[]} uses @returns {ClientReport} */
function clientReport(client, index, uses) {
  const capabilities = /** @type {Record<Feature, Support>} */ (
    Object.fromEntries(featureNames.map((feature) => [feature, FEATURES[feature].status[index]]))
  );
  const features = uses.map((use) => ({ ...use, status: capabilities[use.feature] }));
  return { client, capabilities, features };
}

const compatibilityRecommendations = {
  'mail-html': 'Provide balanced Tier-1 email HTML.',
  'gmail-clip': 'Reduce the UTF-8 size of the final HTML to the Gmail clip budget.',
  'outlook-mso-wrap': `Use a one-cell MSO wrapper with a fixed width of at most ${MAIL_STACK_WIDTH_PX}px.`,
  'apple-mail-dark-tokens': 'Declare both schemes and pair resolved tokens for text and its backdrop.',
  'mail-safe-stack': `Use a fluid single-column table capped at ${MAIL_STACK_WIDTH_PX}px.`,
};

/**
 * Evaluate a Stage 1 checkpoint. Supply its emitted HTML and any proposed message-wide or per-block features
 * as lists of the names in the capability matrix. Each block declaration needs its model ID.
 * Findings for degraded or fallback features are warnings. Unsupported features and HTML guardrail failures
 * block the checkpoint. Apple Mail's dark-token check applies as a warning when that feature is requested.
 * @param {unknown} input A record with html, optional surface ('email' or 'mail'), features and blocks.
 */
export function evaluateMailMatrix(input) {
  /** @type {Diagnostic[]} */ const blockers = [];
  /** @type {Diagnostic[]} */ const warnings = [];
  /** @type {Blocker} */ const block = (code, path, message) => {
    blockers.push({ client: 'all', code, path, message });
  };
  const limits = { stackWidthLimitPx: MAIL_STACK_WIDTH_PX };
  const checkpoint = isDataRecord(input) ? input : null;
  const surface = checkpoint && ownValue(checkpoint, 'surface');
  if (!checkpoint) {
    block('mail-matrix-input', 'input', 'Expected a Stage 1 email checkpoint record.');
  } else if (surface !== undefined && surface !== 'mail' && surface !== 'email') {
    block('mail-surface', 'surface', 'Expected the email surface.');
  }
  if (!checkpoint || blockers.length) {
    return { ok: false, surface: null, ...limits, gmail: null, clients: [], blockers, warnings };
  }

  const uses = [
    ...collectFeatures(ownValue(checkpoint, 'features'), 'features', block),
    ...collectBlockFeatures(ownValue(checkpoint, 'blocks'), block),
  ];
  const html = ownValue(checkpoint, 'html');
  // The email's own HTML says when it fills a button, so no block has to declare it.
  const fills = typeof html === 'string' && html.includes(BUTTON_FILL);
  const declared = uses.some(({ feature }) => feature === 'filled-buttons');
  if (fills && !declared) uses.push({ feature: 'filled-buttons', path: 'html' });
  for (const blockId of svgImages(html)) uses.push({ feature: 'svg-images', path: 'html', blockId });
  const { gmail, findings } = analyzeMailCompatibility(html);
  for (const { client, ...finding } of findings) {
    const recommendation = compatibilityRecommendations[finding.code];
    if (client === 'gmail') {
      blockers.push({ ...finding, client: 'gmail-web', recommendation });
      blockers.push({ ...finding, client: 'gmail-mobile', recommendation });
    } else if (client === 'outlook') {
      blockers.push({ ...finding, client: 'outlook-desktop', recommendation });
    } else if (client === 'all') {
      blockers.push({ ...finding, client, recommendation });
    } else if (client === 'apple-mail' && uses.some(({ feature }) => feature === 'dark-mode-token-switching')) {
      warnings.push({ ...finding, client, recommendation });
    }
  }

  const clients = CLIENTS.map((client, index) => clientReport(client, index, uses));
  for (const { client, features } of clients) {
    for (const { status, ...use } of features) {
      if (status === 'native') continue;
      const diagnostics = status === 'unsupported' ? blockers : warnings;
      diagnostics.push({
        ...use, client, code: `mail-feature-${status}`,
        message: `${client} requires an alternative for ${use.feature}.`,
        recommendation: FEATURES[use.feature].recommendation,
      });
    }
  }
  return { ok: blockers.length === 0, surface: /** @type {const} */ ('email'), ...limits, gmail, clients,
    blockers, warnings };
}
