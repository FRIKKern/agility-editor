// Restores a node's inline styles when a mount that set them is taken down.

/**
 * Capture only the inline properties this mount owns, including their priorities.
 * @param {HTMLElement} node @param {string[]} properties
 */
export function saveStyles(node, properties) {
  const { style } = node;
  const saved = properties.map((key) => ({
    key, value: style.getPropertyValue(key), priority: style.getPropertyPriority(key),
  }));
  return () => {
    for (const { key, value, priority } of saved) style.setProperty(key, value, priority);
  };
}
