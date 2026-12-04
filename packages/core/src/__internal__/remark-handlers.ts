import type { Options } from 'remark-stringify'

type Handle = NonNullable<NonNullable<Options['handlers']>['strong']>
type State = Parameters<Handle>[2]
type AttentionNode = {
  type: 'strong' | 'emphasis'
  marker?: string
  children: never[]
}

const markerOf = (node: AttentionNode, state: State) => {
  const marker = node.marker || state.options[node.type]
  return marker === '_' ? '_' : '*'
}

// Write a strong node or an emphasis node with the marker that the node
// has. The `attention` field hands the marker to remark, which then checks
// that the node reads back: a marker next to a letter on one side and
// punctuation on the other does not open or close, as in `**bold:**text`.
// Remark writes the letter as a character reference there, or takes the
// other marker.
//
// The function is what a remark without the `attention` field calls. It
// writes the marker as it is.
function attention(type: AttentionNode['type'], size: number): Handle {
  const handle: Handle = (node: AttentionNode, _, state, info) => {
    const sequence = markerOf(node, state).repeat(size)
    const exit = state.enter(type)
    const tracker = state.createTracker(info)
    let value = tracker.move(sequence)
    value += tracker.move(
      state.containerPhrasing(node, {
        before: value,
        after: sequence.charAt(0),
        ...tracker.current(),
      })
    )
    value += tracker.move(sequence)
    exit()
    return value
  }

  return Object.assign(handle, {
    attention: (node: AttentionNode, state: State) => {
      const marker = markerOf(node, state)
      return {
        construct: type,
        markers: marker === '*' ? ['*', '_'] : ['_', '*'],
        sizes: [size],
      }
    },
    peek: (node: AttentionNode, _: unknown, state: State) =>
      markerOf(node, state),
  })
}

export const remarkHandlers: Required<Options>['handlers'] = {
  text: (node, parent, state, info) => {
    // A plugin can add a text node with no value, for example an emoji
    // without an image.
    const value = node.value ?? ''
    const next = info.after ?? ''
    const lineEnd = /^[\r\n]/.test(next)
    // A line end from a sibling is a soft break inside the block. Two
    // spaces before it make a hard break, so `safe` must encode them.
    if (lineEnd && parent?.children.at(-1) !== node)
      return state.safe(value, info)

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
    return state.safe(value.slice(0, end), { ...info, after }) + trailing
  },
  strong: attention('strong', 2),
  emphasis: attention('emphasis', 1),
}
