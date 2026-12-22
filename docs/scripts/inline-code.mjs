/** The longest inline code kept on one line; it fits a phone's text column. */
const MAX_LENGTH = 24;

/**
 * Give short inline code the `.wf-nowrap` class, so a line never breaks inside
 * `#[cfg]`, `-F`, or `throws: any`. Longer code still wraps where it must.
 *
 * @returns {import('satteri').HastPluginDefinition}
 */
export const inlineCode = () => ({
  name: 'wf-inline-code',
  element: {
    filter: ['code'],
    visit(node, ctx) {
      const parent = ctx.parent(node);
      if (parent?.type === 'element' && parent.tagName === 'pre') return;
      if (ctx.textContent(node).length <= MAX_LENGTH) {
        ctx.setProperty(node, 'className', ['wf-nowrap']);
      }
    },
  },
});
