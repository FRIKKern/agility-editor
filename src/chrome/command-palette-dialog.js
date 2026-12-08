/** @typedef {{el?: Element, active(): boolean, onEscape?: (event: KeyboardEvent) => void}} Layer */

/** @param {Element} panel */
export function delegateBarkEscape(panel) {
	const stack = /** @type {{stack: Layer[]} | undefined} */ (globalThis[Symbol.for('ui-sdk.layers@2')])?.stack
	const layer = stack?.findLast(({ el }) => el === panel)
	// The pinned BarkUI layer cancels Escape before emitting openchange. The palette handles its own Escape.
	if (layer) layer.onEscape = undefined
	const top = stack?.findLast((entry) =>
		entry.active() && (entry.el?.ownerDocument ?? document) === panel.ownerDocument)
	return !top || top === layer
}

/** @param {HTMLElement} root */
function* portalScopes(root) {
	for (let scope = /** @type {Document | ShadowRoot} */ (root.getRootNode()); scope;) {
		yield scope
		scope = 'host' in scope ? /** @type {Document | ShadowRoot} */ (scope.host.getRootNode()) : null
	}
}

/** @param {HTMLElement} root @param {string | null} selector */
function resolveBarkPortal(root, selector) {
	if (selector) for (const scope of portalScopes(root)) {
		const target = scope.querySelector(selector)
		if (target) return target
	}
	const doc = root.ownerDocument
	return typeof doc.defaultView?.HTMLElement.prototype.showPopover === 'function' ? root : doc.body
}

/** @typedef {{parent: Node, marker?: Node}} PartPlacement */
/** @typedef {{panel: PartPlacement, backdrop: PartPlacement, sheet?: {parent: Node, selector: string}}} Placement */

const hasNode = (nodes, node) => Array.from(nodes).includes(node)
const isMarker = (node, part) => node.nodeType === node.COMMENT_NODE && node.nodeValue === `ui-dialog ${part}`
const viewportSelector = 'ui-dialog-viewport[data-slot="dialog-viewport"]'

/** @returns {PartPlacement} */
function barkPartPlacement(root, node, part, records, previous = {parent: root}) {
	let marker
	let placement = previous
	for (const {target, addedNodes, removedNodes} of records) {
		if (hasNode(addedNodes, node)) {
			if (marker) placement = { parent: target, marker }
			else if (target === root && hasNode(removedNodes, placement.marker)) placement = { parent: root }
			marker = undefined
		}
		// BarkUI restores the part and leaves a fresh placeholder when it moves to another portal.
		if (target === root && hasNode(removedNodes, node)) {
			marker = Array.from(addedNodes).find((candidate) => isMarker(candidate, part))
		}
	}
	return placement
}

/** @param {HTMLElement} root @param {HTMLElement} panel @param {HTMLElement} backdrop */
export function barkDialogPlacement(root, panel, backdrop) {
	const hasPlaceholder = (part) => [...root.childNodes].some((node) => isMarker(node, part))
	const ownsPlacement = (node, target, part) => node.parentNode === target && hasPlaceholder(part) === (target !== root)
	/** @param {PartPlacement} placement */
	function ownsTracked(node, placement, part) {
		const { parent, marker } = placement
		return node.parentNode === parent && (marker ? marker.parentNode === root : !hasPlaceholder(part))
	}
	const hasSheet = () => panel.getAttribute('data-presentation') === 'sheet'
	const selector = () => root.getAttribute('container')
	const contentSelector = () => panel.getAttribute('container') ?? selector()
	/** @type {Placement | undefined} */ let placed
	/** @type {(() => void) | undefined} */ let readMoves
	/** @type {(() => void) | undefined} */ let stopTracking
	/** @type {HTMLElement} */ let fallbackViewport

	function canOpen() {
		try {
			root.matches(selector() || '*')
			panel.matches(contentSelector() || '*')
			return true
		} catch (error) {
			if (error.name === 'SyntaxError') return false
			throw error
		}
	}

	/** @param {() => boolean} isOpen */
	function trackOpen(isOpen) {
		readMoves?.()
		stopTracking?.()
		const doc = root.ownerDocument
		const Observer = doc.defaultView?.MutationObserver
		if (!Observer) return
		const openingSelector = contentSelector()
		const observer = new Observer(refresh)
		for (const scope of portalScopes(root)) observer.observe(scope, { childList: true, subtree: true })
		// A re-portal can rebind the BarkUI layer. Suppress its Escape before any target or bubble listeners run.
		const guardEscape = (event) => { if (event.key === 'Escape') delegateBarkEscape(panel) }
		doc.addEventListener('keydown', guardEscape, true)
		readMoves = refresh
		stopTracking = () => {
			observer.disconnect()
			doc.removeEventListener('keydown', guardEscape, true)
			readMoves = stopTracking = undefined
		}
		queueMicrotask(() => { if (readMoves === refresh) refresh() })

		function refresh(records = observer.takeRecords()) {
			if (!isOpen() || !root.isConnected) return stopTracking()
			if (!records.length && placed) return
			const content = barkPartPlacement(root, panel, 'content', records, placed?.panel)
			const shade = barkPartPlacement(root, backdrop, 'backdrop', records, placed?.backdrop)
			const viewport = /** @type {HTMLElement} */ (content.parent)
			const sheet = hasSheet() && viewport.matches?.(viewportSelector)
				? sheetPlacement(viewport, shade, records, openingSelector) : undefined
			placed = { panel: content, backdrop: shade, sheet }
		}
	}

	function sheetPlacement(viewport, shade, records, openingSelector) {
		const additions = records.filter(({addedNodes}) => hasNode(addedNodes, viewport)).map(({target}) => target)
		const previous = placed?.panel.parent === viewport ? placed.sheet : undefined
		const current = previous ?? { parent: additions.shift() ?? viewport.parentNode, selector: openingSelector }
		const configured = contentSelector()
		// BarkUI moves the existing viewport without replacing the content marker. Verify its destination
		// against the backdrop's move, or against a changed content selector for a content-only move.
		if (configured === selector() && shade !== placed?.backdrop && additions.includes(shade.parent)) {
			return { parent: shade.parent, selector: configured }
		}
		if (additions.length && configured !== current.selector && canOpen()) {
			if (additions[0] === resolveBarkPortal(root, configured)) return { parent: additions[0], selector: configured }
		}
		return current
	}

	function owns(open, enhanced) {
		const inline = ownsPlacement(panel, root, 'content') && ownsPlacement(backdrop, root, 'backdrop')
		readMoves?.()
		if (inline && !open) placed = undefined
		if (inline && (!enhanced || !open)) return true
		if (!enhanced || !panel.isConnected) return false
		if (!canOpen()) return false
		const parent = panel.parentElement
		if (placed) {
			return ownsTracked(panel, placed.panel, 'content') && ownsTracked(backdrop, placed.backdrop, 'backdrop') &&
				(!hasSheet() || (placed.sheet && parent?.parentNode === placed.sheet.parent && parent.matches(viewportSelector)))
		}
		const container = resolveBarkPortal(root, contentSelector())
		const backdropContainer = resolveBarkPortal(root, selector())
		if (!container || !ownsPlacement(backdrop, backdropContainer, 'backdrop')) return false
		if (!hasSheet()) return ownsPlacement(panel, container, 'content')
		if (parent?.parentNode !== container || !hasPlaceholder('content') ||
			!parent.matches(viewportSelector)) return false
		fallbackViewport ??= parent
		return parent === fallbackViewport
	}

	return { owns, trackOpen, recordOpen: () => readMoves?.(), canOpen }
}
