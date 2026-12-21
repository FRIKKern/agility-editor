// The upstream runner marks only uncancelled bp-fleet-paint events. At this pin the inline editor also
// cancels the event and inserts its HTML. Trace that wiring in the synced canvas source as data, without
// executing downloaded code. This recognises the pinned dispatch forms only. A changed path needs review.
import assert from 'node:assert/strict';

export async function inlinePainted(read, types) {
  const source = async (file) => (await read(`packages/editor/src/canvas/${file}.js`)).toString();
  const handler = await source('painted-text-inline');
  assert.match(handler, /"bp-fleet-paint": onPaint/);
  assert.match(handler, /Object.entries\(events\)\) body.addEventListener\(type, listener\)/);
  assert.match(handler, /onPaint\(event\) \{\s*event.preventDefault\(\);\s*const html = event.detail\?\.html;/);
  assert.match(handler, /paint\(typeof html === "string" && html.trim\(\) \? html :/);
  assert.match(handler, /function paint\(html, source\) \{[^]*?body.innerHTML = html;/);

  const painted = new Set();
  for (const file of ['embed-node', 'technical-node']) {
    const node = await source(file);
    const dispatch = node.match(/const wireNative = ([^;]+);\s*const nativeInline = wireNative \? wireNative\(body,/);
    assert.ok(dispatch, `${file} dispatch changed`);
    for (const [, names, module] of node.matchAll(/import \{ ([^}]+) \} from "\.\/(.*?-inline)\.js";/g)) {
      const wire = names.split(', ').find((n) => n.startsWith('wire') && dispatch[1].includes(n));
      if (!wire) continue;
      const wrapper = await source(module);
      assert.ok(wrapper.includes(`export function ${wire}(`), module);
      assert.match(wrapper, /import \{ wirePaintedTextInline \} from "\.\/painted-text-inline.js"/);
      assert.match(wrapper, /wirePaintedTextInline\(body,/);
      if (wire === 'wireStatsInline') {
        assert.match(dispatch[1], /isStatsType\(bpType\) \? wireStatsInline/);
        const list = wrapper.match(/isStatsType = type => (\[[^\]]+\])\.includes\(type\)/);
        assert.ok(list, 'stats dispatch changed');
        for (const type of JSON.parse(list[1])) painted.add(type);
      } else if (wire === 'wireFleetTextInline') {
        assert.match(dispatch[1], /isFleetTextType\(bpType\) \? .*wireFleetTextInline\(el, options, bpType\)/);
        assert.match(wrapper, /isFleetTextType = type => Object.hasOwn\(DESCRIBE, type\)/);
        const table = wrapper.match(/const DESCRIBE = \{([^]*?)\n\};/);
        assert.ok(table, 'fleet dispatch changed');
        for (const [, type] of table[1].matchAll(/^  ([\w-]+): \{/gm)) painted.add(type);
        for (const [, type] of wrapper.matchAll(/^DESCRIBE\.(\w+) =/gm)) painted.add(type);
      } else {
        const direct = dispatch[1].match(new RegExp(`bpType === "([\\w-]+)" [?] ${wire}\\b`));
        assert.ok(direct, `${wire} dispatch changed`);
        painted.add(direct[1]);
      }
    }
  }
  const publicTypes = types.filter(type => painted.has(type));
  assert.equal(publicTypes.length, 12, 'review the public kinds painted by inline handlers');
  return publicTypes;
}
