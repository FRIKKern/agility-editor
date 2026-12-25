// Contract 0.2 shares the canvas history with 0.1. Only the copy sent across the seam uses Core's spelling.
import { isDataRecord } from '../model/intent.js';
import { isBlockBindingOp } from '../ops/block-binding.js';
import { checkIncomingOp } from '../ops/incoming-op.js';
import { OpRefused } from '../ops/place.js';

/** A host cannot send a host-local op, a verb that is not a string, or a site-style op that would be refused. */
export function checkRemoteOp(op) {
  checkIncomingOp(op);
  if (isBlockBindingOp(op) || op.op === 'restore-removed-block')
    throw new OpRefused('unsupported-op', `${op.op} is host-local; a host that accepts ops cannot send it`);
  if (op.op === 'pin-frame' && Object.hasOwn(op, 'implied'))
    throw new OpRefused('unsupported-op', 'pin-frame implied is host-local; a host keeps a frame pin: null unpins');
}

// Core shallow-merges a JSON object. An omitted slot cannot remove a key, and null writes a value.
function checkValue(value, parents = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return;
  if (parents.has(value) || !(Array.isArray(value) || isDataRecord(value)))
    throw Object.assign(new OpRefused('patch', 'This can’t be done here. The page is unchanged.'),
      { technical: 'Core cannot represent this patch or its inverse as JSON' });
  parents.add(value);
  for (const item of Array.isArray(value) ? value : Object.values(value)) checkValue(item, parents);
  parents.delete(value);
}

function translate(op, section, outbound) {
  checkRemoteOp(op);
  const copy = structuredClone(op);
  if (op.op === 'patch-block') {
    if (Object.hasOwn(op, 'set') === Object.hasOwn(op, 'patch'))
      throw new OpRefused('patch', 'A patch-block needs exactly one of set and patch');
    const key = Object.hasOwn(op, 'set') ? 'set' : 'patch';
    if (!isDataRecord(op[key])) throw new OpRefused('patch', 'A patch-block needs a field map');
    checkValue(op[key]);
    const value = copy[key];
    delete copy[key];
    copy[outbound ? 'patch' : 'set'] = value;
  }
  if (op.op === 'move-block') {
    if (!section || typeof op.section !== 'string' || !op.section.trim() || op.section !== section.id)
      throw new OpRefused('section', 'Moving a child requires its section id');
    const siblings = section.blocks.map((block) => block.id).filter((id) => id !== op.id);
    if (siblings.length !== section.blocks.length - 1 || ('after' in op) === ('to' in op))
      throw new OpRefused('move-block', 'A move needs one child and one destination');
    const to = 'to' in op ? op.to : op.after === null ? 0 : siblings.indexOf(op.after) + 1;
    if (!Number.isInteger(to) || to < 0 || to > siblings.length || ('after' in op && op.after !== null && !to))
      throw new OpRefused('move-block', 'The move destination must be in the same section');
    delete copy.to;
    delete copy.after;
    if (outbound) copy.after = to ? siblings[to - 1] : null;
    else copy.to = to;
  }
  return copy;
}

/** The section immediately before the op supplies the reading order for a move. */
export const toCoreOp = (op, section = null) => translate(op, section, true);
export const fromCoreOp = (op, section = null) => translate(op, section, false);
