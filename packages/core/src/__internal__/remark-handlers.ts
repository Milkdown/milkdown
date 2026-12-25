import type { Options } from 'remark-stringify'

export const remarkHandlers: Required<Options>['handlers'] = {
  text: (node, parent, state, info) => {
    // A plugin can add a text node with no value, for example an emoji
    // without an image.
    const value = node.value ?? ''
    const next = info.after ?? ''
    // The default handler gives the siblings to `safe`. Unsafe patterns
    // with `beforeNode` or `afterNode` need them, for example the `:`
    // before a text directive.
    const siblings = parent ? parent.children : []
    const index = state.indexStack[state.indexStack.length - 1] ?? -1
    const beforeNode = index > 0 ? siblings[index - 1] : undefined
    const afterNode = index >= 0 ? siblings[index + 1] : undefined
    const lineEnd = /^[\r\n]/.test(next)
    // A line end from a sibling is a soft break inside the block. Two
    // spaces before it make a hard break, so `safe` must encode them.
    if (lineEnd && parent?.children.at(-1) !== node)
      return state.safe(value, { ...info, beforeNode, afterNode })

    // `safe` writes a space or a tab before a line end as `&#x20;` or
    // `&#x9;`. The trailing spaces and tabs stay out of `safe` and are
    // written as they are. The rest of the text is still escaped.
    let end = value.length
    while (end > 0 && (value[end - 1] === ' ' || value[end - 1] === '\t')) end--
    const trailing = value.slice(end)
    // At the end of the block a parser drops that whitespace, so the
    // patterns check the text against the line end. This escapes the last
    // `#` of a heading such as `Issue # `, which would close the heading.
    const after = lineEnd ? next : trailing + next
    // An `afterNode` pattern matches at the end of the value that `safe`
    // gets. When the trailing whitespace is cut, the next node does not
    // touch that value, so it is not given.
    return (
      state.safe(value.slice(0, end), {
        ...info,
        after,
        beforeNode,
        afterNode: trailing ? undefined : afterNode,
      }) + trailing
    )
  },
}
