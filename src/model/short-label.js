/** @param {string} label */
export function shortLabel(label) {
  const chars = [...label.replace(/\s+/g, ' ')];
  return chars.length > 48 ? `${chars.slice(0, 47).join('').replace(/\s+\S*$/, '')}…` : chars.join('');
}
