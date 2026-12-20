// Recorded minima include every measured run, boundary and focus ring. The browser also checks the
// identity, order and visibility of each block and drives each enabled control with real keyboard input.
const words = (value) => typeof value === 'string' && !!value.trim();
const list = (values) => Array.isArray(values) && values.length > 0;
const looks = ['390 light', '390 dark', '1280 light', '1280 dark'];

// The original recordings predate pixel samples and the two message-top links.
// Fresh walks must cover both of those links too, in keyboard order.
const originalLinks = ['Read the full issue', 'Add to calendar', 'See the plots'];
export const NEWSLETTER_LINKS = Object.freeze([...originalLinks, 'Back to the top', 'Directions']);
function newsletterLinks(row) {
  const expected = row.mailPixels === undefined ? originalLinks : NEWSLETTER_LINKS;
  if (expected === NEWSLETTER_LINKS && (!Array.isArray(row.mailPixels) || row.mailPixels.length !== expected.length
    || !expected.every((name, i) => row.mailPixels[i]?.label === name))) return false;
  return row.mailLinks?.length === expected.length && expected.every((name, i) => row.mailLinks[i] === name);
}

// Repeated strings share a dictionary on disk. Each occurrence still owns a separate keyboard index.
export function controlNames(data, row) {
  return row.controls.map((v) => Number.isInteger(v) ? data.labels?.[v] : v);
}

export function accessibility(data, law) {
  const { text, nonText, defects } = law.threshold;
  if (text !== 7 || nonText !== 3 || defects !== 0) throw new Error('invalid A11Y-1 threshold');
  if (!words(data?.page) || !list(data.blocks) || !data.blocks.every(words) || !list(data.views)) {
    throw new Error('no page, blocks or views recorded');
  }
  const failures = [];
  const seen = data.views.map((view) => view.look);
  if (seen.length !== looks.length || !looks.every((look) => seen.includes(look))) {
    failures.push('missing or repeated width and scheme');
  }
  for (const view of data.views) {
    for (const surface of ['reader', 'editor']) {
      const at = [data.page, view.look, surface].join(' ');
      const row = view[surface];
      const fail = (reason) => failures.push(at + ': ' + reason);
      if (!list(row?.controls) || !list(row.operated)) throw new Error(at + ': no controls or keyboard readings');
      if (!Number.isInteger(row.samples) || row.samples < data.blocks.length) fail('missing text samples');
      const names = controlNames(data, row);
      if (!names.every(words)) fail('unnamed control');
      const covered = [...row.operated, ...row.disabled].sort((a, b) => a - b);
      if (covered.length !== row.controls.length || covered.some((index, i) => index !== i)) {
        fail('incomplete keyboard walk');
      }
      const measures = ['text', 'boundary', 'focus'];
      if (surface === 'editor') {
        measures.push('proof', 'terminal', 'preheader', 'inbox', 'mail');
        const used = row.operated.map((i) => names[i]);
        const required = ['Email', 'Terminal', 'Desktop', 'Mobile', 'On', 'Off', 'View HTML source',
          '80 characters', '100 characters', '120 characters', 'Previous block', 'Next block',
          'Rendered terminal preview', 'Email content preview', 'Reset', 'Check page', 'Row', 'Column'];
        if (data.key === 'head') required.push('Details');
        if (data.key !== 'h1') required.push('Cancel');
        if (view.look.startsWith('390')) required.push('Full-size email content');
        for (const name of required) if (!used.includes(name)) fail('missing keyboard operation ' + name);
        if (['h1', 'head', 'rsvp'].includes(data.key) && row.sliders !== data.blocks.length) {
          fail('missing slider operations');
        }
        if (row.sliders && (!used.includes('Undo') || !used.includes('Redo'))) fail('no history operations');
        if (!Array.isArray(row.mailLinks) || !row.mailLinks.every(words)) fail('invalid mail link names');
        if (data.key === 'head' && !newsletterLinks(row)) fail('missing newsletter links');
      }
      if (data.key === 'rsvp') {
        measures.push('value', 'note');
        if (surface === 'editor') measures.push('bound');
      }
      for (const key of measures) {
        const min = ['boundary', 'focus', 'proof'].includes(key) ? nonText : text;
        if (!Number.isFinite(row[key]) || row[key] > 21 || row[key] < min) fail(key + ' contrast below ' + min);
      }
      if (!Array.isArray(row.alt) || !row.alt.every((alt) => alt === '' || words(alt))) fail('missing image alt');
      if (surface === 'reader') {
        if (!list(row.levels)) throw new Error(at + ': no outline');
        let previous = 0;
        for (const level of row.levels) {
          if (!Number.isInteger(level) || level < 1 || level > 6 || level > previous + 1) fail('skipped heading level');
          previous = level;
        }
      }
    }
  }
  return failures;
}
