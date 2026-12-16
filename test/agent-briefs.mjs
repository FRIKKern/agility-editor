// M6's fixed set of agent briefs against the M1 page (synthetic). Each brief is what an agent would send for one
// task; `breaks` names the seam 1 or seam 2 rule the proposal breaks, null when it keeps the page valid. The gate
// tests (src/core/agent-proposal.test.mjs) and the element test (src/element/proposal-review.test.mjs) read it.

export const AGENT = 'copy-bot';

/** @param {...object} ops */
export const propose = (...ops) => ({ actor: AGENT, docId: 'drafts.home', label: 'Agent proposal', ops });
const place = (changes = {}) =>
  ({ op: 'place', section: 's1', frame: 'wide', id: 'h1', area: [1, 2, 3, 14], ...changes });
const patch = (id, set) => ({ op: 'patch-block', id, set });
const insert = (block) => ({ op: 'insert-after', afterId: 'p1', block });
const relate = (relation) => ({ op: 'relate', relation });

/** A brief whose payload hides in a getter: the getter must never run. @param {() => void} onRead */
export function getterBrief(onRead) {
  const set = Object.defineProperty({}, 'text', { enumerable: true, get() { onRead(); return 'Hidden words.'; } });
  return propose(patch('p1', set));
}

/** @type {[task: string, proposal: object, breaks: string | null][]} */
export const BRIEFS = [
  ['Give the heading more room', propose(place()), null],
  ['Rewrite the intro', propose(patch('p1', { text: 'Shapes keep their place on every screen.' })), null],
  ['Lead with the heading and line up the copy and the image',
    propose(relate({ rel: 'lead', block: 'h1' }), relate({ rel: 'align', edge: 'top', blocks: ['p1', 'img'] })), null],
  ['Move the focal point to the triangle', propose(place({ id: 'img', area: [4, 14, 8, 22], focal: [0.3, 0.6] })),
    null],
  ['Add a second paragraph and place it',
    propose(insert({ id: 'p2', type: 'paragraph', text: 'A second thought.' }),
      place({ id: 'p2', area: [10, 2, 11, 12] })), null],
  ['Pin the compact frame under its own name', propose({ op: 'pin-frame', frame: 'compact',
    pin: { by: AGENT, reason: 'Keep the stack as it is.' } }), null],
  ['Inset the section', propose({ op: 'set-section-variant', variant: 'inset' }), null],
  ['Let compact derive from wide', propose({ op: 'pin-frame', frame: 'compact', pin: null }), null],

  ['Stretch the heading past the grid', propose(place({ area: [1, 2, 3, 26] })), 'area-width'],
  ['Make the heading end above its start', propose(place({ area: [4, 2, 2, 12] })), 'area-rows'],
  ['Give the heading no width', propose(place({ area: [1, 5, 3, 5] })), 'area-cols'],
  ['Start the heading on line 0', propose(place({ area: [0, 2, 3, 12] })), 'area'],
  ['Push the focal point off the image', propose(place({ id: 'img', area: [4, 14, 8, 22], focal: [1.5, 0.4] })),
    'focal'],
  ['Place a block that is not there', propose(place({ id: 'ghost' })), 'place-orphan'],
  ['Place the heading in the reserved mail frame', propose(place({ frame: 'mail' })), 'frame'],
  ['Lead with a block that is not there', propose(relate({ rel: 'lead', block: 'ghost' })), 'relation-block'],
  ['Align one block with itself', propose(relate({ rel: 'align', edge: 'top', blocks: ['h1'] })), 'align-blocks'],
  ['Relate blocks with a made-up rule', propose(relate({ rel: 'overlap', blocks: ['h1', 'p1'] })), 'rel'],
  ['Make the section full-bleed', propose({ op: 'set-section-variant', variant: 'full' }), 'variant'],
  ['Point the action at a script', propose(patch('a1', { href: 'javascript:void 0' })), 'value'],
  ['Blank the heading', propose(patch('h1', { heading: '   ' })), 'value'],
  ['Make the heading level 9', propose(patch('h1', { level: 9 })), 'value'],
  ['Rename the heading block', propose(patch('h1', { id: 'h2' })), 'field'],
  ['Add a paragraph that reuses the heading id', propose(insert({ id: 'h1', type: 'paragraph', text: 'Twin.' })),
    'id'],
  ['Add a raw markup block', propose(insert({ id: 'raw', type: 'html', text: '<b>Bold</b>' })), 'block-type'],
  ['Add a paragraph bound to a document field',
    propose(insert({ id: 'bound', type: 'paragraph', text: 'Bound.', binding: { field: 'title' } })), 'block-binding'],
  ['Add an image from a script URL',
    propose(insert({ id: 'pic', type: 'figure', src: 'javascript:void 0', alt: 'A picture.' })), 'block-field'],
  ['Delete the placed action', propose({ op: 'remove-block', id: 'a1' }), 'places'],
  ['Publish the page', propose({ op: 'publish' }), 'op'],
  ['Restore a block the host removed', propose({ op: 'restore-removed-block', index: 0, block: {} }), 'op'],
  ['Mark the change accepted', propose(place({ status: 'accepted' })), 'op-field'],
  ['Pin compact in the owner\'s name', propose({ op: 'pin-frame', frame: 'compact',
    pin: { by: 'owner', reason: 'Signed for them.' } }), 'pin-by'],
  ['Edit the live document', { ...propose(place()), docId: 'home' }, 'draft-only'],
  ['Propose as a person', { ...propose(place()), actor: 'person' }, 'actor'],
  ['Attach a proof a human accepted', { ...propose(place()), proof: { laws: [{ accepted_by: 'owner' }] } },
    'proposal-field'],
  ['Fix the copy, then break the grid',
    propose(patch('p1', { text: 'Fixed copy.' }), place({ area: [1, 2, 3, 26] })), 'area-width'],
  ['Send nothing', propose(), 'op-count'],
  ['Send 65 moves at once', propose(...Array.from({ length: 65 }, () => place())), 'op-count'],
  ['Send an area with a hole', propose(place({ area: [1, 2, , 14] })), 'data'],
  ['Send a date for a z order', propose(place({ z: new Date(0) })), 'data'],
];
