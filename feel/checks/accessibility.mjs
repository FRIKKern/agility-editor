// Recorded minima include every measured run, boundary and focus ring. The browser also checks the
// identity, order and visibility of each block and drives each enabled control with real keyboard input.
const words = (value) => typeof value === 'string' && !!value.trim();
const list = (values) => Array.isArray(values) && values.length > 0;
const looks = ['390 light', '390 dark', '1280 light', '1280 dark'];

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
      for (const name of [...row.controls, ...row.operated, ...row.disabled]) {
        if (!words(name)) fail('unnamed control');
      }
      const enabled = row.controls.filter((name) => !row.disabled.includes(name));
      if (enabled.length !== row.operated.length || !enabled.every((name) => row.operated.includes(name))
        || new Set(row.controls).size !== row.controls.length
        || row.disabled.some((name) => !row.controls.includes(name))) fail('incomplete keyboard walk');
      for (const key of ['text', 'boundary', 'focus']) {
        const min = key === 'text' ? text : nonText;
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
