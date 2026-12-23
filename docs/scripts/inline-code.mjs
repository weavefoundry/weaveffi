/** The longest inline code kept on one line; it fits a phone's text column. */
const MAX_LENGTH = 30;

/**
 * Give short inline code the `.wf-nowrap` class, so a line never breaks inside
 * `#[cfg]`, `-F`, or `throws: any`. Longer code breaks at its spaces instead: each
 * word that's short enough gets a `.wf-nowrap` span of its own.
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
      // Already split, or code with markup inside.
      if (node.children.some((child) => child.type !== 'text')) return;
      const text = ctx.textContent(node);
      if (text.length <= MAX_LENGTH) {
        ctx.setProperty(node, 'className', ['wf-nowrap']);
        return;
      }
      if (!text.includes(' ')) return;
      ctx.replaceNode(node, {
        type: 'element',
        tagName: 'code',
        properties: node.properties ?? {},
        children: text.split(/( +)/).map((part) => {
          const word = { type: 'text', value: part };
          if (part.trim() === '' || part.length > MAX_LENGTH) return word;
          return {
            type: 'element',
            tagName: 'span',
            properties: { className: ['wf-nowrap'] },
            children: [word],
          };
        }),
      });
    },
  },
});
