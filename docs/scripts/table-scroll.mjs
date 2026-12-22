/**
 * Wrap every Markdown table in a `.wf-table` container, which scrolls when the
 * table is wider than the page. Starlight scrolls the `<table>` itself by
 * giving it `display: block`, which some browsers and screen readers then stop
 * treating as a table.
 *
 * @returns {import('satteri').HastPluginDefinition}
 */
export const tableScroll = () => ({
  name: 'wf-table-scroll',
  element: {
    filter: ['table'],
    visit(node, ctx) {
      ctx.wrapNode(node, {
        type: 'element',
        tagName: 'div',
        properties: { className: ['wf-table'] },
        children: [],
      });
    },
  },
});
