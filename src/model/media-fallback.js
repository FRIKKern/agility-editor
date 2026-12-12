/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {'web' | 'email' | 'tui'} Surface */
/** @typedef {keyof typeof ASPECT_RATIOS} Aspect */
/** @typedef {{ src: string, width?: number }} Source */
/** @typedef {{ src: string, width: number }} Rendition */
/**
 * @typedef {{
 *   kind?: 'image' | 'video', src?: string, width?: number, srcset?: readonly Rendition[],
 *   poster?: string, posterWidth?: number, focal?: readonly [number, number], aspect?: Aspect,
 *   alt?: string, caption?: string, decorative?: boolean, darkModeToken?: string,
 *   tui?: { halfBlock?: boolean, ascii?: string, caption?: string }
 * }} Media
 * @typedef {{ width?: number, trueColor?: boolean }} MediaOptions
 * @typedef {{ kind: 'ascii' | 'caption', text: string } | { kind: 'omitted' }} TerminalFallback
 * @typedef {{ ok: false, surface: Surface | undefined, blockers: Finding[] }} Blocked
 * @typedef {{
 *   ok: true, surface: 'web', kind: 'image' | 'video', src: string, width?: number, srcset: Rendition[],
 *   poster?: string, alt: string, focal: [number, number], aspect: Aspect, ratio: number | null
 * }} WebMedia
 * @typedef {{
 *   ok: true, surface: 'email', kind: 'image', src: string, width: number, alt: string, darkModeToken?: string
 * }} EmailMedia
 * @typedef {{ ok: true, surface: 'tui' } & (TerminalFallback | { kind: 'half-block', fallback: TerminalFallback })}
 *   TerminalMedia
 */

const ASPECT_RATIOS = { '16:9': 16 / 9, '4:3': 4 / 3, '1:1': 1, '3:4': 3 / 4, auto: null };
const EMAIL_MAX_WIDTH = 600;
const TOKEN = /^token:[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/;
const RASTER_DATA = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z0-9+/]+={0,2}$/i;

/** @param {unknown} value @returns {value is number} */
function positive(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** @param {unknown} value */
function pixelWidth(value) {
  if (positive(value) && Number.isSafeInteger(value)) return value;
}

/** @param {string} value */
function isDataUrl(value) {
  return /^data:/i.test(value);
}

/** @param {unknown} value @returns {value is string} */
function safeUrl(value) {
  if (typeof value !== 'string' || !value || /[\s\\\p{Cc}\p{Cf}<>"']/u.test(value)) return false;
  if (isDataUrl(value)) return RASTER_DATA.test(value) && (value.length - value.indexOf(',') - 1) % 4 === 0;
  const authority = /^https?:\/\/([^/?#]+)/i.exec(value)?.[1];
  if (authority) return !authority.includes('@') && URL.canParse(value);
  return !/^(?:\/\/|[?#]|[^/?#]*:)/.test(value);
}

/** @param {Media} media @param {Finding[]} blockers */
function readSources(media, blockers) {
  /** @param {unknown} value @param {string} path */
  function readUrl(value, path) {
    if (value == null || value === '') return;
    if (safeUrl(value)) return value;
    blockers.push({ code: 'media-url', path, message: 'Use a safe media URL.' });
  }

  const src = readUrl(media.src, 'media.src');
  const posterSrc = readUrl(media.poster, 'media.poster');
  const width = pixelWidth(media.width);
  const posterWidth = pixelWidth(media.posterWidth);
  const source = src && { src, ...(width !== undefined && { width }) };
  const poster = posterSrc && { src: posterSrc, ...(posterWidth !== undefined && { width: posterWidth }) };
  /** @type {Map<number, Rendition>} */ const renditions = new Map();
  if (media.srcset != null && !Array.isArray(media.srcset)) {
    blockers.push({ code: 'media-srcset', path: 'media.srcset', message: 'Use a list of width-tagged sources.' });
  }
  for (const [index, rendition] of (Array.isArray(media.srcset) ? media.srcset : []).entries()) {
    const path = `media.srcset[${index}]`;
    const renditionSrc = readUrl(rendition?.src, `${path}.src`);
    const renditionWidth = pixelWidth(rendition?.width);
    if (rendition?.src == null || rendition.src === '') {
      blockers.push({ code: 'media-srcset', path: `${path}.src`, message: 'Supply a URL for this source.' });
    }
    if (renditionWidth === undefined) {
      blockers.push({ code: 'media-width', path: `${path}.width`, message: 'Use a positive integer source width.' });
    }
    if (renditionSrc && renditionWidth !== undefined && !renditions.has(renditionWidth)) {
      renditions.set(renditionWidth, { src: renditionSrc, width: renditionWidth });
    }
  }
  if (src && width !== undefined && !renditions.has(width)) renditions.set(width, { src, width });
  return { source, poster, srcset: [...renditions.values()].sort((a, b) => a.width - b.width) };
}

/** @typedef {ReturnType<typeof readSources>} Sources */

/** @param {Rendition[]} srcset @param {number} width */
function selectRendition(srcset, width) {
  return srcset.find((entry) => entry.width >= width) ?? srcset.at(-1);
}

/** @param {unknown} value */
function coordinate(value) {
  if (typeof value !== 'number' || Number.isNaN(value)) return 0.5;
  return Math.max(0, Math.min(1, value));
}

/** @param {unknown} value */
function visibleText(value) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/gu, ' ').trim();
  if (/\p{Cc}/u.test(text)) return '';
  const glyphs = text.replace(/\p{Default_Ignorable_Code_Point}/gu, '');
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(glyphs) ? text : '';
}

/** @param {Surface | undefined} surface @param {Finding[]} blockers @returns {Blocked} */
function blocked(surface, blockers) {
  return { ok: false, surface, blockers };
}

/** @param {string} path @param {string} message @returns {Finding} */
function missingFallback(path, message) {
  return { code: 'media-missing-fallback', path, message };
}

/** @param {Media} media @param {Sources} sources @param {MediaOptions} options @returns {WebMedia | Blocked} */
function resolveWeb(media, { source, poster, srcset }, { width }) {
  const aspect = media.aspect ?? 'auto';
  if (typeof aspect !== 'string' || !Object.hasOwn(ASPECT_RATIOS, aspect)) {
    return blocked('web', [{ code: 'media-aspect', path: 'media.aspect', message: 'Use a supported aspect lock.' }]);
  }
  const selected = positive(width) ? selectRendition(srcset, width) ?? source : source ?? srcset.at(-1);
  const visual = selected ?? poster;
  if (!visual) return blocked('web', [missingFallback('media.src', 'Supply a Web source or poster.')]);
  const focal = Array.isArray(media.focal) ? media.focal : [];
  return {
    ok: true, surface: 'web', kind: selected ? media.kind ?? 'image' : 'image', ...visual, srcset,
    ...(selected && poster && { poster: poster.src }), alt: media.decorative === true ? '' : visibleText(media.alt),
    focal: [coordinate(focal[0]), coordinate(focal[1])], aspect, ratio: ASPECT_RATIOS[aspect],
  };
}

/** @param {Source | undefined} source @returns {source is Source} */
function emailSource(source) {
  return !!source && !isDataUrl(source.src);
}

/** @param {Media} media @param {Sources} sources @param {MediaOptions} options @returns {EmailMedia | Blocked} */
function resolveEmail(media, { source, poster, srcset }, { width }) {
  const limit = positive(width) ? Math.max(1, Math.min(EMAIL_MAX_WIDTH, Math.floor(width))) : EMAIL_MAX_WIDTH;
  const staticPoster = emailSource(poster) ? poster : undefined;
  const selected = media.kind === 'video' ? staticPoster
    : selectRendition(srcset.filter(emailSource), limit) ?? (emailSource(source) ? source : staticPoster);
  const decorative = media.decorative === true;
  const alt = decorative ? '' : visibleText(media.alt);
  const token = media.darkModeToken;
  /** @type {Finding[]} */ const blockers = [];
  if (!selected) {
    const path = media.kind === 'video' ? 'media.poster' : 'media.src';
    blockers.push(missingFallback(path, 'Supply a static image or poster for Email.'));
  }
  if (!decorative && !alt) {
    blockers.push(missingFallback('media.alt', 'Describe the image or mark it decorative.'));
  }
  if (token !== undefined && (typeof token !== 'string' || !TOKEN.test(token))) {
    blockers.push({ code: 'media-token', path: 'media.darkModeToken', message: 'Use a named alternate asset token.' });
  }
  if (blockers.length) return blocked('email', blockers);
  return {
    ok: true, surface: 'email', kind: 'image', src: selected.src,
    width: Math.min(limit, selected.width ?? limit), alt, ...(token !== undefined && { darkModeToken: token }),
  };
}

/** @param {Media} media @param {MediaOptions} options @returns {TerminalMedia | Blocked} */
function resolveTui(media, { trueColor }) {
  const ascii = typeof media.tui?.ascii === 'string' ? media.tui.ascii.replaceAll('\r\n', '\n') : '';
  const caption = visibleText(media.tui?.caption) || visibleText(media.alt) || visibleText(media.caption);
  /** @type {TerminalFallback} */
  let fallback;
  if (/[^ \n]/.test(ascii) && !/[^ -~\n]/.test(ascii)) fallback = { kind: 'ascii', text: ascii };
  else if (media.decorative === true) fallback = { kind: 'omitted' };
  else if (caption) fallback = { kind: 'caption', text: `[media: ${caption.replace(/\p{Bidi_Control}/gu, '')}]` };
  else return blocked('tui', [missingFallback('media.tui', 'Supply visible ASCII art or a media description.')]);

  if (trueColor === true && media.tui?.halfBlock === true) {
    return { ok: true, surface: 'tui', kind: 'half-block', fallback };
  }
  return { ok: true, surface: 'tui', ...fallback };
}

/**
 * Resolve a Tier-1 render plan from authored data. Width is the target in CSS pixels. Web chooses the first
 * rendition at or above it, or the widest available. The primary source is the default without a target.
 * Email uses a single image or video poster and carries the alternate asset token for a dark-mode-aware consumer.
 * Mark half-block art available when the caller has art input ready. The returned fallback stays usable if
 * the terminal renderer declines the art. All supplied URLs are checked before any plan is returned.
 * @param {Media} media @param {Surface | 'mail'} surface @param {MediaOptions} [options]
 * @returns {WebMedia | EmailMedia | TerminalMedia | Blocked}
 */
export function resolveMediaFallback(media, surface, options = {}) {
  const target = surface === 'mail' ? 'email' : surface;
  if (target !== 'web' && target !== 'email' && target !== 'tui') {
    return blocked(undefined, [{ code: 'media-surface', path: 'surface', message: 'Use a Tier-1 media surface.' }]);
  }
  if (media == null || typeof media !== 'object' || Array.isArray(media)) {
    return blocked(target, [{ code: 'media-shape', path: 'media', message: 'Supply a media record.' }]);
  }
  if (media.kind !== undefined && media.kind !== 'image' && media.kind !== 'video') {
    return blocked(target, [{ code: 'media-kind', path: 'media.kind', message: 'Use image or video media.' }]);
  }
  /** @type {Finding[]} */ const blockers = [];
  const sources = readSources(media, blockers);
  if (blockers.length) return blocked(target, blockers);
  if (target === 'web') return resolveWeb(media, sources, options);
  if (target === 'email') return resolveEmail(media, sources, options);
  return resolveTui(media, options);
}
