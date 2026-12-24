// What is changed between two versions of the same words.

/** What `was` and `now` have alike before and after what is changed between them. @param {string} was
 * @param {string} now @param {number} [at] the caret in `was`. In "a b c" that becomes "a c" either space can have
 *   gone, and then the caret tells: it stood right after the change. */
export function alike(was, now, at = -1) {
  const place = at + now.length - was.length, from = Math.min(at, place);
  if (from >= 0 && was.slice(0, from) === now.slice(0, from) && was.slice(at) === now.slice(place)) {
    return { head: from, tail: was.length - at };
  }
  const most = Math.min(was.length, now.length);
  let head = 0, tail = 0;
  while (head < most && was[head] === now[head]) head++;
  while (tail < most - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  return { head, tail };
}
