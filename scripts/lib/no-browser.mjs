// Owner rule 2026-12-11: no browser, screenshot, Playwright, simulator or window tests on a machine
// marked no-browser (the Studio). Enforced here instead of a line in every brief. The machine-wide
// marker comes first so CI runners that set their own HOME are covered too.
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const NO_BROWSER_MARKERS = Object.freeze([
  '/Users/Shared/fleet/no-browser',
  join(homedir(), '.config', 'fleet', 'no-browser'),
]);
export const NO_BROWSER_MARKER = NO_BROWSER_MARKERS[1];

// The Air is the fleet's visual host; the Mini takes no visual steps either.
export function noBrowserMessage(marker) {
  return (
    `Nettleseren startes ikke her: maskinen er merket med ${marker}. ` +
    'Kjør nettleser-, skjermbilde- og vindutester på Air: ' +
    "zsh /Users/frikk/pilot/pilot-kit/fleet/scripts/mac-run.sh air '<kommando>', under visual-lock."
  );
}
export const NO_BROWSER_MESSAGE = noBrowserMessage('~/.config/fleet/no-browser');

// FLEET_NO_BROWSER_MARKER names one more marker, so a test can mark a child process (a temp path, never the real
// file). It adds to the two markers and never replaces them: it can mark a machine, never unmark one.
export const noBrowserMarkers = (env = process.env) =>
  (env.FLEET_NO_BROWSER_MARKER ? [...NO_BROWSER_MARKERS, env.FLEET_NO_BROWSER_MARKER] : NO_BROWSER_MARKERS);

// markerPath: one path or a list; tests pass a temp path. Default: both markers, machine-wide first.
/** @param {string | readonly string[]} [markerPath] */
export function assertBrowserAllowed(markerPath = noBrowserMarkers()) {
  const markers = Array.isArray(markerPath) ? markerPath : [markerPath];
  const hit = markers.find((m) => existsSync(m));
  if (hit) {
    const message = noBrowserMessage(hit === NO_BROWSER_MARKER ? '~/.config/fleet/no-browser' : hit);
    const err = /** @type {NodeJS.ErrnoException & { marker?: string }} */ (new Error(message));
    err.code = 'FLEET_NO_BROWSER';
    err.marker = hit;
    throw err;
  }
}
