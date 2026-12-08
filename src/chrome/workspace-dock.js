import { createChromeButton } from './button.js';

/** @typedef {string | number | null} Badge */
/** @typedef {{ id: string, label: string, panel: Node, badge?: Badge }} Tab */
/** @typedef {{ activeTab?: string, badges?: Readonly<Record<string, Badge>>, collapsed?: boolean }} DockState */

let nextDockId = 0;

/**
 * Mounts the inspector panels once. Sync applies partial updates. A null or empty badge clears that tab's badge.
 * @param {Document} doc
 * @param {{ tabs: readonly Tab[], activeTab?: string, onTabChange?: (id: string) => void }} options
 */
export function createWorkspaceDock(doc, { tabs, activeTab, onTabChange }) {
  const ids = new Set(tabs.map(({ id }) => id));
  if (ids.has('') || ids.size !== tabs.length) throw new RangeError('Inspector tab IDs must be nonempty and unique');

  const dock = doc.createElement('aside');
  dock.dataset.slot = 'agility-workspace-dock';
  dock.setAttribute('aria-label', 'Inspector');
  const tabset = /** @type {HTMLElement & { value?: string }} */ (doc.createElement('ui-tabs'));
  tabset.dataset.slot = 'tabs';
  tabset.id = `agility-inspector-tabs-${++nextDockId}`;
  tabset.setAttribute('aria-label', 'Inspector tabs');

  const list = doc.createElement('ui-tabs-list');
  list.dataset.slot = 'tabs-list';
  list.setAttribute('aria-label', 'Inspector tabs');
  const indicator = doc.createElement('ui-tabs-indicator');
  indicator.dataset.slot = 'tabs-indicator';
  tabset.append(list);

  const selected = ids.has(activeTab) ? activeTab : tabs[0]?.id;
  const panels = new Map();
  const badges = new Map();
  for (const { id, label, panel, badge } of tabs) {
    const tab = doc.createElement('ui-tabs-tab');
    tab.setAttribute('value', id);
    const target = doc.createElement('span');
    target.dataset.slot = 'tabs-tab';
    const name = doc.createElement('span');
    name.textContent = label;
    const count = doc.createElement('span');
    count.dataset.slot = 'agility-tab-badge';
    setBadge(count, badge);
    target.append(name, count);
    tab.append(target);
    list.append(tab);
    badges.set(id, count);

    const panelHost = doc.createElement('ui-tabs-panel');
    panelHost.dataset.slot = 'tabs-panel';
    panelHost.setAttribute('value', id);
    panelHost.setAttribute('keep-mounted', '');
    panelHost.hidden = id !== selected;
    panelHost.append(panel);
    tabset.append(panelHost);
    panels.set(id, panelHost);
  }
  list.append(indicator);

  let collapsed = false;
  const toggle = createChromeButton(doc, 'Hide inspector', () => sync({ collapsed: !collapsed }));
  toggle.slot.setAttribute('aria-controls', tabset.id);
  toggle.setDisabled(tabs.length === 0);
  dock.append(toggle.host, tabset);

  tabset.addEventListener('valuechange', (event) => {
    const id = /** @type {CustomEvent} */ (event).detail?.value;
    if (event.target === tabset && !event.defaultPrevented && !collapsed && ids.has(id)) onTabChange?.(id);
  });

  /** @param {DockState} state */
  function sync({ activeTab: nextTab, badges: nextBadges, collapsed: nextCollapsed }) {
    if (nextCollapsed !== undefined) {
      collapsed = nextCollapsed;
      const label = collapsed ? 'Show inspector' : 'Hide inspector';
      toggle.host.setAttribute('aria-label', label);
      toggle.slot.setAttribute('aria-expanded', String(!collapsed));
      toggle.slot.textContent = label;
      if (collapsed && tabset.contains(doc.activeElement)) toggle.slot.focus();
      tabset.hidden = collapsed;
    }
    if (ids.has(nextTab)) {
      if ('value' in tabset) {
        if (tabset.value !== nextTab) tabset.value = nextTab;
      } else {
        // Seed selection and visibility before BarkUI upgrades the element.
        tabset.setAttribute('value', nextTab);
        for (const [id, panel] of panels) panel.hidden = id !== nextTab;
      }
    }
    if (nextBadges) {
      for (const [id, count] of badges) {
        if (Object.hasOwn(nextBadges, id)) setBadge(count, nextBadges[id]);
      }
    }
  }

  sync({ activeTab: selected, collapsed: false });
  return { dock, sync };
}

/** @param {HTMLElement} node @param {Badge} [badge] */
function setBadge(node, badge) {
  const text = String(badge ?? '');
  node.hidden = text === '';
  node.textContent = text ? ` (${text})` : '';
}
