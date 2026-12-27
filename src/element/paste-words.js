/** Words copied with a picture are words. A blank text entry lets the picture through. Without a file even
 * spaces and line breaks can be what the author copied. @param {ClipboardEvent} event */
export function pasteWords({ clipboardData: data }) {
  const words = data?.getData('text/plain') ?? '';
  return data?.files?.length && !words.trim() ? '' : words;
}

/** Only a mounted picture receiver can decide to take the files instead of these words.
 * @param {DataTransfer} data @param {string} words */
export function fileNames(data, words) {
  // Finder supplies plain names. A formatted copy (including a spreadsheet cell) carries the author's words.
  const formatted = ['text/html', 'text/rtf', 'application/rtf', 'text/tab-separated-values'];
  if (data.types?.some((type) => formatted.includes(type))) return false;
  const lines = words.trim().normalize().split(/[\r\n\u2028\u2029]+/).map((line) => line.trim());
  if (lines.length !== data.files.length) return false;
  // Finder can hide the extension. Try longer names first so lake.png can still stand for lake.png.jpg.
  const names = Array.from(data.files, (file) => file.name.trim().normalize());
  for (const name of names.sort((a, b) => b.length - a.length)) {
    const dot = name.lastIndexOf('.');
    let at = lines.indexOf(name);
    // A browser names clipboard pixels image.png even when the word “image” came from the selection.
    if (at < 0 && dot > 0 && name !== 'image.png') at = lines.indexOf(name.slice(0, dot));
    if (at < 0) return false;
    lines.splice(at, 1);
  }
  return true;
}
