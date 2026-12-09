// Whether a header value is one bare mailbox address (local@domain), as mail-envelope.js accepts it.
const LOCAL = /^[a-z\d!#$%&'*+\-/=?^_`{|}~]+(?:\.[a-z\d!#$%&'*+\-/=?^_`{|}~]+)*$/i;
const DOMAIN_LABEL = /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i;

/** @param {string} value */
export function isMailbox(value) {
  const [local, domain, extra] = value.split('@');
  return extra === undefined && !!domain && value.length <= 254 && local.length <= 64
    && LOCAL.test(local) && domain.split('.').every((label) => DOMAIN_LABEL.test(label));
}
