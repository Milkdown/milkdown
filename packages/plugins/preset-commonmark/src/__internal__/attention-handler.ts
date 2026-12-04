import type { Attention, Handle, State } from 'mdast-util-to-markdown'

type AttentionNode = { type: 'strong' | 'emphasis'; marker?: string }

/// A handler with the fields that remark reads from the handler of a
/// strong node and an emphasis node.
type AttentionHandle = Handle & { attention: Attention; peek: Handle }

const markerOf = (node: AttentionNode, state: State) => {
  const marker = node.marker || state.options[node.type]
  return marker === '_' ? '_' : '*'
}

/// Make a handler that writes a strong node or an emphasis node with the
/// marker that the node has.
///
/// The `attention` field hands the marker to remark, which then checks
/// that the node reads back: a marker next to a letter on one side and
/// punctuation on the other does not open or close, as in `**bold:**text`.
/// Remark writes the letter as a character reference there, or takes the
/// other marker.
///
/// The function is what a remark without the `attention` field calls. It
/// writes the marker as it is.
export function attentionHandler(
  type: AttentionNode['type'],
  size: number
): AttentionHandle {
  const handle: Handle = (node: AttentionNode, _, state, info) => {
    const sequence = markerOf(node, state).repeat(size)
    const exit = state.enter(type)
    const tracker = state.createTracker(info)
    let value = tracker.move(sequence)
    value += tracker.move(
      state.containerPhrasing(node as never, {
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
