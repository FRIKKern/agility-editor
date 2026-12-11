export const MAX_DRAFT_BYTES = 1024 * 1024;
export const DRAFT_TOO_LARGE = 'Draft body must be at most 1 MiB.';
// An author's words: the page and its size in MB, not the draft body's limit in MiB (1 MiB is over 1 MB, so it's true).
export const DRAFT_SIZE_HELP = 'The page is too big to save: over 1 MB. Use smaller images or shorten the page.';
export const DRAFT_IMAGE_TOO_LARGE = 'This image is too big: with it, the page would be over 1 MB and can’t be saved. '
  + 'Choose a smaller image or paste a web address.';

/** The exact PUT body, so the inspector and the save count the same bytes. */
export const draftPayload = (section, fields, rev) => JSON.stringify({ section, fields, rev });

/** @param {string} payload */
export const draftTooLarge = (payload) => new TextEncoder().encode(payload).length > MAX_DRAFT_BYTES;
