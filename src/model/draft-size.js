export const MAX_DRAFT_BYTES = 1024 * 1024;
export const DRAFT_TOO_LARGE = 'Draft body must be at most 1 MiB.';
export const DRAFT_SIZE_HELP = 'The draft is over 1 MiB. Use smaller images or shorten the page.';
export const DRAFT_IMAGE_TOO_LARGE = 'This image is too large: it would push the draft over 1 MiB. '
  + 'Choose a smaller image or paste a web address.';

/** The exact PUT body, so the inspector and the save count the same bytes. */
export const draftPayload = (section, fields, rev) => JSON.stringify({ section, fields, rev });

/** @param {string} payload */
export const draftTooLarge = (payload) => new TextEncoder().encode(payload).length > MAX_DRAFT_BYTES;
