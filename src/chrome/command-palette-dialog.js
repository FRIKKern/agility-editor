/** @typedef {{el?: Element, component?: string, active(): boolean,
 * onEscape?: (event: KeyboardEvent) => void}} Layer */

const barkLayers = () => /** @type {{stack: Layer[]} | undefined} */ (globalThis[Symbol.for('ui-sdk.layers@2')])?.stack
const topBarkLayer = (panel, stack = barkLayers()) => stack?.findLast((entry) =>
	entry.active() && (entry.el?.ownerDocument ?? document) === panel.ownerDocument)

/** @param {Element} panel */
export function delegateBarkEscape(panel) {
	const stack = barkLayers()
	const layer = stack?.findLast(({ el }) => el === panel)
	// The pinned BarkUI layer cancels Escape before emitting openchange. The palette handles its own Escape.
	if (layer) layer.onEscape = undefined
	const top = topBarkLayer(panel, stack)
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
/** @typedef {{panel: PartPlacement, backdrop: PartPlacement, viewportParent?: Node}} Placement */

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
		/** @type {WeakMap<Element, Node>} */ const childPlaceholders = new WeakMap()
		const observer = new Observer(refresh)
		for (const scope of portalScopes(root)) observer.observe(scope, { childList: true, subtree: true })
		observer.observe(panel, { attributeFilter: ['container'] })
		// A re-portal can rebind the BarkUI layer. Suppress its Escape before any target or bubble listeners run.
		const guardEscape = (event) => { if (event.key === 'Escape') delegateBarkEscape(panel) }
		doc.addEventListener('keydown', guardEscape, true)
		doc.addEventListener('keydown', escapeChild)
		readMoves = refresh
		stopTracking = () => {
			observer.disconnect()
			doc.removeEventListener('keydown', guardEscape, true)
			doc.removeEventListener('keydown', escapeChild)
			readMoves = stopTracking = undefined
		}
		queueMicrotask(() => { if (readMoves === refresh) refresh() })

		/** @param {KeyboardEvent} event */
		function escapeChild(event) {
			if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
			if (!isOpen() || !root.isConnected) return
			const stack = barkLayers()
			if (topBarkLayer(panel, stack)?.el !== panel) return
			const path = event.composedPath()
			const child = stack.findLast(({el, active}) => el && el !== panel && active() && path.includes(el))
			if (child?.component !== 'dialog') return
			const scope = /** @type {Document | ShadowRoot} */ (child.el.getRootNode())
			if (!child.el.contains(scope.activeElement)) return
			// BarkUI can push the palette above a child when it remounts. Keep Escape with the focused child.
			refresh()
			if (panel.contains(child.el) || panel.contains(childPlaceholders.get(child.el))) child.onEscape?.(event)
		}

		function refresh(records = observer.takeRecords()) {
			if (!isOpen() || !root.isConnected) return stopTracking()
			if (!records.length && placed) return
			// A portaled child can lack a BarkUI parent layer when opened without a trigger.
			for (const {addedNodes, removedNodes} of records) {
				const content = Array.from(removedNodes).find((node) => node !== panel && node.localName === 'ui-dialog-content')
				if (!content) continue
				const marker = Array.from(addedNodes).find((node) => isMarker(node, 'content'))
				if (marker) childPlaceholders.set(content, marker)
			}
			const content = barkPartPlacement(root, panel, 'content', records, placed?.panel)
			const shade = barkPartPlacement(root, backdrop, 'backdrop', records, placed?.backdrop)
			const viewport = /** @type {HTMLElement} */ (content.parent)
			const viewportParent = hasSheet() && viewport.matches?.(viewportSelector)
				? sheetParent(viewport, shade, records) : undefined
			placed = { panel: content, backdrop: shade, viewportParent }
		}
	}

	function sheetParent(viewport, shade, records) {
		let parent = placed?.panel.parent === viewport ? placed.viewportParent : undefined
		let overrideMove
		let backdropMove = false
		for (const [index, record] of records.entries()) {
			if (hasNode(record.removedNodes, viewport)) parent ??= record.target
			if (!hasNode(record.addedNodes, viewport)) continue
			parent ??= record.target
			backdropMove ||= record.target === shade.parent
			// Changing the panel override moves the existing viewport synchronously, without a new content marker.
			const removed = records[index - 1], changed = records[index - 2]
			if (changed?.type === 'attributes' && changed.target === panel && hasNode(removed.removedNodes, viewport)) {
				overrideMove = record.target
			}
		}
		const override = panel.getAttribute('container')
		if (override === null && shade !== placed?.backdrop && backdropMove) return shade.parent
		if (overrideMove && canOpen()) {
			// On override removal, the backdrop records the inherited portal even when the root has no selector.
			const rootSelector = selector()
			const configured = override ?? rootSelector
			const target = configured || rootSelector ? resolveBarkPortal(root, configured) : shade.parent
			if (target === overrideMove && (override !== null || target === shade.parent)) return target
		}
		return parent ?? viewport.parentNode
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
				(!hasSheet() || (parent?.parentNode === placed.viewportParent && parent.matches(viewportSelector)))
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
