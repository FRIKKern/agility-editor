/** Words copied with a picture are words. A blank text entry lets the picture through. Without a file even
 * spaces and line breaks can be what the author copied. @param {ClipboardEvent} event */
export function pasteWords({ clipboardData: data }) {
  const words = data?.getData('text/plain') ?? '';
  return data?.files?.length && !words.trim() ? '' : words;
}
