// The Email panel's inbox row: what a reader's mail list shows before the email is opened, the subject over the
// preview text, as the envelope sends them (mail-inbox.js). A note under it says where each comes from, so the author
// knows what to change on the canvas, and says when a phone cuts the subject short. The row only reads: the page's
// main heading and body text are edited where they are.
import { typeName } from '../model/block-type-name.js';

/** @typedef {ReturnType<typeof import('../core/mail-inbox.js').planInbox>} Envelope */
/** @typedef {import('../core/mail-inbox.js').Copy['source']} Source */

const SUBJECT_FROM = {
  heading: 'The subject is the page’s main heading.',
  explicit: 'The subject is set for this email.',
  none: 'Give the page a heading to give the email a subject.',
};
const PREVIEW_FROM = {
  explicit: 'The preview text is set for this email.',
  none: 'Write a paragraph below the title to give it preview text.',
};

/** @param {Envelope} envelope @param {Source} subject @param {Source} preview @param {string} [from] */
export function inboxNote({ subject: { sourceGraphemes, limit, mobileLimit } }, subject, preview, from = 'email body') {
  const lead = preview === 'body' ? `The preview text comes from the ${from}.`
    : PREVIEW_FROM[preview] ?? PREVIEW_FROM.none;
  const notes = [SUBJECT_FROM[subject] ?? SUBJECT_FROM.none, lead];
  if (sourceGraphemes > limit) notes.push(`The subject is cut at ${limit} characters.`);
  else if (sourceGraphemes > mobileLimit)
    notes.push(`Phones show about ${mobileLimit} characters of a subject; this one has ${sourceGraphemes}.`);
  return notes.join(' ');
}

/**
 * @param {HTMLElement} row the row, holding the subject and preheader parts
 * @param {HTMLElement} note the line under it
 */
export function createInboxRow(row, note) {
  const part = (name) => /** @type {HTMLElement} */ (row.querySelector(`[data-slot=agility-mail-${name}]`));
  const subject = part('subject');
  const preheader = part('preheader');
  subject.dir = preheader.dir = 'auto';

  /** @param {HTMLElement} line @param {string} text @param {string} empty */
  function fill(line, text, empty) {
    line.textContent = text || empty;
    line.style.fontStyle = text ? '' : 'italic';
  }

  /** @typedef {ReturnType<typeof import('../core/mail-preview.js').planMailPreview>['checkpoint']} Checkpoint */
  /** @param {{ envelope?: Envelope, checkpoint?: Checkpoint }} [preview] */
  function show(preview) {
    const { envelope, checkpoint } = preview ?? {};
    row.hidden = note.hidden = !envelope || !checkpoint;
    if (!envelope || !checkpoint) return;
    fill(subject, envelope.subject.text, '(no subject)');
    fill(preheader, envelope.preheader.text, '(no preview text)');
    // An inbox shows the whole subject to a screen reader, and to a pointer as a tooltip, though it cuts the line.
    subject.title = envelope.subject.text;
    const { mail, preheader: lead } = checkpoint;
    const block = lead.blockId && mail.chunks.flatMap(c => c.nodes).find(n => n.id === lead.blockId);
    note.textContent = inboxNote(envelope, checkpoint.subject.source, lead.source,
      block ? `${typeName(block.sourceType).toLowerCase()} block` : undefined);
  }

  return { show };
}
