export const MAX_DRAFT_BYTES = 1024 * 1024;
// The server's 413. The editor shows DRAFT_SIZE_HELP for any 413, so only a script reads this, in the same words.
// The limit is 1 MiB, which is over 1 MB, so "over 1 MB" is true whenever a page is refused.
export const DRAFT_TOO_LARGE = 'The page is too big to save: over 1 MB.';
export const DRAFT_SIZE_HELP = `${DRAFT_TOO_LARGE} Use smaller images or shorten the page.`;
export const DRAFT_IMAGE_TOO_LARGE = 'This image is too big: with it, the page would be over 1 MB '
  + 'and can’t be saved. Choose a smaller image or paste a web address.';

/** The exact PUT body, so the inspector and the save count the same bytes. `missing` names bound fields the list
 * leaves out on purpose (field-ledger.js). */
export const draftPayload = (section, fields, rev, missing) => JSON.stringify({ section, fields, rev, missing });

/** @param {string} payload */
export const draftTooLarge = (payload) => new TextEncoder().encode(payload).length > MAX_DRAFT_BYTES;
