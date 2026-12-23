/** The first child of `node` with one of the tag `names`. */
const child = (node, names) =>
  node?.children.find((c) => c.type === 'element' && names.includes(c.tagName));

/** @param {import('hast').Element} table */
function columnCount(table) {
  const row = child(child(table, ['thead', 'tbody']), ['tr']);
  return row ? row.children.filter((c) => c.type === 'element').length : 0;
}

/**
 * Wrap every Markdown table in a `.wf-table` container, which scrolls when the
 * table is wider than the page. Starlight scrolls the `<table>` itself by
 * giving it `display: block`, which some browsers and screen readers then stop
 * treating as a table.
 *
 * Tables of five or more columns also get `.wf-table--wide`, and nine or more
 * `.wf-table--matrix`. A `:has()` selector could count columns too, but Safari
 * rematches those on every DOM change, which froze the playground. The
 * first cell of each of their rows becomes its header, so a screen reader can
 * say which row a cell is in.
 *
 * @returns {import('satteri').HastPluginDefinition}
 */
export const tableScroll = () => ({
  name: 'wf-table-scroll',
  element: {
    filter: ['table'],
    visit(node, ctx) {
      const columns = columnCount(node);
      const className = ['wf-table'];
      if (columns >= 5) className.push('wf-table--wide');
      if (columns >= 9) className.push('wf-table--matrix');
      if (columns >= 5) {
        for (const row of child(node, ['tbody'])?.children ?? []) {
          const label = row.type === 'element' && child(row, ['td']);
          if (label) ctx.setProperty(label, 'role', 'rowheader');
        }
      }
      ctx.wrapNode(node, {
        type: 'element',
        tagName: 'div',
        properties: { className },
        children: [],
      });
    },
  },
});
