// The token source can be replaced here when Barkpark publishes its terminal token adapter.
import { terminalToken } from './tokens.js';

/** @param {'light' | 'dark'} [scheme] */
export function paletteFor(scheme = 'dark') {
  const token = (/** @type {Parameters<typeof terminalToken>[0]} */ name) => terminalToken(name, scheme);
  return {
    workspace: token('--bark-sunken-background'),
    panel: token('--bark-raised-background'),
    raised: token('--bark-raised-depth-2'),
    sheet: token('--bark-base-background'),
    ink: token('--bark-base-foreground'),
    muted: token('--bark-base-muted-foreground'),
    separator: token('--bark-base-border'),
    edge: token('--bark-base-input'),
    ring: token('--bark-base-ring-border'),
    selected: token('--bark-base-selected'),
    link: token('--bark-base-info-text'),
    pill: token('--bark-base-info-soft'),
    proof: token('--bark-base-success-text'),
    alert: token('--bark-base-danger-text'),
  };
}

/** @returns {`#${string}`} */
const inkOf = (/** @type {number} */ value) => `#${value.toString(16).padStart(6, '0')}`;

/** Convert numeric tokens at the renderer boundary without reducing them to terminal palette indices. */
export function styleOf(/** @type {number} */ fg, /** @type {number} */ bg, bold = false) {
  return { fg: inkOf(fg), bg: inkOf(bg), bold };
}
