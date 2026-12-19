import { projectBlock } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { digest, manifestReader } from './surface-manifest-read.js';
import { planSurfaceBuild } from './surface-plan.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('../model/binding.js').DocValues} DocValues */
/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('./surface-plan.js').ArtifactReport} ArtifactReport */
/** @typedef {ArtifactReport & { sourceFingerprint: string, artifactFingerprint: string }} ArtifactEvidence */
/** @typedef {import('./surface-plan.js').TasteReport & {
 *   stamp?: string, surface?: string, sourceFingerprint?: string,
 *   checkpointFingerprint?: string, artifactFingerprint?: string,
 * }} TasteEvidence */
/** @typedef {{ checkpoint?: ArtifactEvidence, candidate?: ArtifactEvidence, taste?: TasteEvidence }} Evidence */
/** @typedef {{ schema?: DocSchema, evidence?: Partial<Record<Surface, Evidence>> }} ManifestOptions */
/** @typedef {typeof SURFACES[number]} Surface */

const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);
const BUILD_SURFACE = /** @type {const} */ ({ web: 'web', email: 'mail', tui: 'tui' });
const EMPTY_SCHEMA = { type: 'page', fields: [] };
const MEDIA = new Set(['figure', 'image', 'media', 'video', 'audio', 'embed']);
const DIGEST = /^sha256:[a-f0-9]{64}(?![\s\S])/;

/** @type {(value: unknown) => value is string} */
const visible = (value) => typeof value === 'string' && /[^\s\p{Default_Ignorable_Code_Point}\p{Cc}]/u.test(value);
const artifactId = (value) => typeof value === 'string' && DIGEST.test(value) ? value : null;
const record = (value) => isDataRecord(value) ? value : {};
const passes = (ok, issues) => ok === true && (issues === undefined || Array.isArray(issues) && issues.length === 0);

class ManifestDataError extends TypeError {
  /** @param {Finding} finding */
  constructor(finding) {
    super(`${finding.path}: ${finding.message}`);
    this.finding = finding;
  }
}

/** @param {string} path @param {string} message @returns {never} */
function invalid(path, message) {
  throw new ManifestDataError({ code: 'manifest-data', path, message });
}

/** @param {unknown} input @param {unknown} schema @param {ReturnType<typeof manifestReader>} reader */
function takeSnapshot(input, schema, reader) {
  const doc = reader.copy(input, 'doc');
  if (!isDataRecord(doc)) invalid('doc', 'expected a source record');
  const fields = Object.hasOwn(doc, 'fields') ? doc.fields : {};
  if (!isDataRecord(fields)) invalid('doc.fields', 'expected a field value record');
  const fieldSchema = /** @type {DocSchema} */ (reader.copy(schema, 'schema'));
  const docFields = { schema: fieldSchema, fields };
  const { fields: _fields, ...source } = doc;
  const fingerprints = { fieldFingerprint: digest(docFields), sourceFingerprint: digest({ source, docFields }) };
  return { doc, fields, schema: fieldSchema, fingerprints };
}

/** Fingerprint the authored source and its doc.fields snapshot.
 * @param {unknown} doc @param {DocSchema} [schema]
 */
export function fingerprintSurfaceSnapshot(doc, schema = EMPTY_SCHEMA) {
  return takeSnapshot(doc, schema, manifestReader(invalid)).fingerprints;
}

/** @param {unknown} blocks @param {DocValues} values @param {DocSchema} schema @param {Finding[]} findings */
function mediaInventory(blocks, values, schema, findings) {
  const rows = [];
  const imageFields = new Set(Array.isArray(schema?.fields) ? schema.fields
    .filter((field) => field?.type === 'image').map(({ name }) => name) : []);

  function add(blockId, path, mediaType, source, alternative) {
    const alt = visible(alternative) ? alternative : null;
    const src = visible(source) ? source : null;
    if (!alt) findings.push({ code: 'media-alt', path, message: 'Media needs readable alt text' });
    rows.push({ blockId, path, mediaType: visible(mediaType) ? mediaType : 'image', src, alt });
  }

  /** @param {Block} block */
  function cardMedia(block, card, path) {
    const ownMedia = card.media != null;
    const media = ownMedia ? card.media : record(card.slots).media;
    if (media == null) return;
    const { type, src, alt } = record(media);
    add(block.id, `${path}.${ownMedia ? 'media' : 'slots.media'}`, type ?? 'image', src, alt);
  }

  function visit(list, path) {
    if (!Array.isArray(list)) return;
    for (const [index, block] of list.entries()) {
      if (!isDataRecord(block) || typeof block.id !== 'string') continue;
      const at = `${path}[${index}]`;
      const owner = /** @type {Block} */ (block);
      const binding = owner.binding;
      if (MEDIA.has(owner.type) || binding?.mode === 'media' || imageFields.has(binding?.field)) {
        const media = binding && imageFields.has(binding.field) && binding.mode === undefined
          ? { ...owner, binding: { ...binding, mode: /** @type {const} */ ('media') } } : owner;
        const projected = projectBlock(media, values);
        const child = record(projected.child), content = record(projected.content);
        const inlineSrc = typeof projected.content === 'string' ? projected.content : null;
        add(block.id, at, child.type ?? content.type ?? block.type,
          projected.src ?? content.src ?? child.src ?? inlineSrc, projected.alt ?? content.alt ?? child.alt);
      }
      if (block.type === 'cards' && Array.isArray(block.items)) {
        block.items.forEach((item, i) => cardMedia(owner, record(item), `${at}.items[${i}]`));
      } else if (block.type === 'card' || block.type === 'cards' || block.type === 'hero') {
        cardMedia(owner, block, at);
      }
      visit(block.blocks, `${at}.blocks`);
    }
  }

  visit(blocks, 'doc.blocks');
  return rows;
}

/** @param {Surface} surface @param {ArtifactEvidence | undefined} artifact @param {string} fingerprint */
function artifactBlockers(surface, artifact, fingerprint) {
  if (artifact === undefined) return ['artifact-missing'];
  if (!isDataRecord(artifact) || !artifactId(artifact.artifactFingerprint)) return ['artifact-invalid'];
  if (artifact.sourceFingerprint !== fingerprint) return ['source-stale'];
  const { parity, fields } = artifact;
  const blockers = [];
  if (parity?.surface !== surface && parity?.surface !== BUILD_SURFACE[surface]) blockers.push('parity-surface');
  if (!passes(parity?.ok, parity?.issues)) blockers.push('parity-failed');
  if (surface !== 'web' && !Array.isArray(fields)) blockers.push('field-coverage');
  return blockers;
}

/** @param {Surface} surface @param {Evidence} evidence @param {string} source @param {boolean} checkpointReady */
function review(surface, { checkpoint, candidate, taste }, source, checkpointReady) {
  let status = 'pending';
  const { stamp, artifactFingerprint, checkpointFingerprint } = taste ?? {};
  const target = artifactId(candidate?.artifactFingerprint);
  if (surface === 'web') status = 'not-applicable';
  else if (taste?.ok === false) status = 'rejected';
  else if (taste !== undefined) {
    const stamped = passes(taste?.ok, taste?.violations) && visible(stamp) &&
      taste.surface === surface && taste.sourceFingerprint === source;
    status = stamped && checkpointReady && target && target === artifactFingerprint &&
      checkpoint?.artifactFingerprint === checkpointFingerprint ? 'approved' : 'invalid';
  }
  return {
    status,
    stamp: status === 'approved' ? stamp : null,
    artifactFingerprint: status === 'approved' ? target : null,
  };
}

/** @param {ArtifactEvidence | undefined} artifact @param {'mail' | 'tui'} surface */
function reportForBuild(artifact, surface) {
  const parity = artifact?.parity;
  return { fields: artifact?.fields, parity: parity?.surface === 'email' && surface === 'mail'
    ? { ...parity, surface } : parity };
}

/** @param {ReturnType<typeof planSurfaceBuild>} plan @param {Surface} surface */
function coverageBlockers(plan, surface) {
  if (surface === 'web') return [];
  return plan.diagnostics.filter((item) => item.surface === BUILD_SURFACE[surface] && item.code.startsWith('field-'))
    .map(({ code }) => code);
}

/** Build a Tier-1 publish manifest. The caller supplies Parity reports, Taste stamps and SHA-256 digests
 * of emitted artifacts. Email accepts the legacy mail Parity tag. Every surface needs a passing checkpoint.
 * A translation can use Stage 2 with approval for its exact source, candidate and checkpoint.
 * @param {unknown} input @param {ManifestOptions} [options]
 */
export function buildSurfaceManifest(input, options = {}) {
  try {
    const reader = manifestReader(invalid), settings = reader.copy(options, 'options');
    if (!isDataRecord(settings)) invalid('options', 'expected an options record');
    const state = takeSnapshot(input, Object.hasOwn(settings, 'schema') ? settings.schema : EMPTY_SCHEMA, reader);
    const evidence = settings.evidence ?? {};
    if (!isDataRecord(evidence)) invalid('options.evidence', 'expected a surface evidence record');
    return manifestFor(state, evidence);
  } catch (error) {
    if (!(error instanceof ManifestDataError)) throw error;
    return {
      version: 1, fieldFingerprint: null, sourceFingerprint: null, media: [], findings: [error.finding],
      surfaces: Object.fromEntries(SURFACES.map((surface) => [surface, {
        ready: false, stage1: { status: 'blocked', artifactFingerprint: null },
        stage2: review(surface, {}, null, false),
        artifact: null, blockers: ['manifest-data'],
      }])),
      ready: false,
    };
  }
}

/** @param {ReturnType<typeof takeSnapshot>} state @param {Partial<Record<Surface, Evidence>>} evidence */
function manifestFor({ doc, fields, schema, fingerprints }, evidence) {
  const buildEvidence = {
    mail: { checkpoint: reportForBuild(evidence.email?.checkpoint, 'mail') },
    tui: { checkpoint: reportForBuild(evidence.tui?.checkpoint, 'tui') },
  };
  const plan = planSurfaceBuild(doc, { schema, values: fields, evidence: buildEvidence });
  const findings = plan.diagnostics.filter(({ surface }) => surface === 'web')
    .map(({ code, path, message }) => ({ code, path, message }));
  const media = mediaInventory(doc.blocks, fields, schema, findings);
  const sourceReady = findings.length === 0;
  const { sourceFingerprint } = fingerprints;
  /** @param {Surface} surface @param {boolean} [webReady] */
  function surfaceState(surface, webReady = true) {
    const info = evidence[surface] ?? {};
    const { checkpoint, candidate } = info;
    const checkpointBlockers = [
      ...artifactBlockers(surface, checkpoint, sourceFingerprint), ...coverageBlockers(plan, surface),
    ];
    if (!sourceReady) checkpointBlockers.unshift('source-invalid');
    const checkpointReady = checkpointBlockers.length === 0;
    const stage1 = {
      status: checkpointReady ? 'ready' : checkpoint === undefined ? 'missing' : 'blocked',
      artifactFingerprint: artifactId(checkpoint?.artifactFingerprint),
    };
    const stage2 = review(surface, info, sourceFingerprint, checkpointReady);
    const useCandidate = stage2.status === 'approved';
    const blockers = [...checkpointBlockers];
    if (!webReady) blockers.push('web-checkpoint');
    if (useCandidate && surface !== 'web') {
      const target = BUILD_SURFACE[surface];
      const candidatePlan = planSurfaceBuild(doc, { schema, values: fields, surfaces: [target],
        evidence: { [target]: { checkpoint: reportForBuild(candidate, target) } } });
      blockers.push(...artifactBlockers(surface, candidate, sourceFingerprint));
      blockers.push(...coverageBlockers(candidatePlan, surface));
    }
    const ready = blockers.length === 0;
    const fingerprint = useCandidate ? stage2.artifactFingerprint : stage1.artifactFingerprint;
    const artifact = ready ? { stage: useCandidate ? 2 : 1, fingerprint } : null;
    return { ready, stage1, stage2, artifact, blockers: [...new Set(blockers)] };
  }
  const web = surfaceState('web');
  const surfaces = { web, email: surfaceState('email', web.ready), tui: surfaceState('tui', web.ready) };
  return { version: 1, ...fingerprints, media, findings, surfaces,
    ready: SURFACES.every((surface) => surfaces[surface].ready) };
}
