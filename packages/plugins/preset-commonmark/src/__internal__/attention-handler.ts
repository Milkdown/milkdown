import type { Attention, Handle, State } from 'mdast-util-to-markdown'

type AttentionNode = { type: 'strong' | 'emphasis'; marker?: string }

/// A handler with the fields that remark reads from the handler of a
/// strong node and an emphasis node.
type AttentionHandle = Handle & { attention: Attention; peek: Handle }

/// A node of the tree that remark reads from markdown.
type MdastNode = {
  type: string
  value?: unknown
  alt?: unknown
  children?: MdastNode[]
}

const markerOf = (node: AttentionNode, state: State) => {
  const marker = node.marker || state.options[node.type]
  return marker === '_' ? '_' : '*'
}

/// What the handlers of one remark processor share about the markers of
/// strong nodes and emphasis nodes.
export interface MarkerContext {
  /// The states that write each mark with its own marker only, with no
  /// other marker to fall back to. A state is the state of one write.
  ownMarkerOnly: WeakSet<State>
}

/// Get the marker context of a remark processor from its `data()`, and
/// create it the first time. Every plugin of the processor that writes
/// marks gets the same context this way.
export const markerContextOf = (data: { markerContext?: MarkerContext }) =>
  (data.markerContext ??= { ownMarkerOnly: new WeakSet() })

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
///
/// While `keepMarkerIn` with the same `context` checks a node, the handler
/// gives remark the marker of the node only.
export function attentionHandler(
  type: AttentionNode['type'],
  size: number,
  context: MarkerContext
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
      const other = marker === '*' ? '_' : '*'
      return {
        construct: type,
        markers: context.ownMarkerOnly.has(state) ? [marker] : [marker, other],
        sizes: [size],
      }
    },
    peek: (node: AttentionNode, _: unknown, state: State) =>
      markerOf(node, state),
  })
}

const hasAttention = (node: MdastNode): boolean =>
  node.type === 'strong' ||
  node.type === 'emphasis' ||
  !!node.children?.some(hasAttention)

// What a node reads as, for a comparison: the kind of each node and the
// characters of its text, without whitespace. Markdown can not keep all
// whitespace, such as the spaces at the end of a block, but the other
// characters say where a mark starts and ends.
const shape = (node: MdastNode): string => {
  if (node.type === 'text') return String(node.value).replace(/\s+/g, '')
  const text = typeof node.value === 'string' ? node.value : node.alt
  const own = typeof text === 'string' ? text.replace(/\s+/g, '') : ''
  return `<${node.type}>${own}${(node.children ?? []).map(shape).join('')}</>`
}

/// Wrap the handler of a node with text in it, such as a paragraph or a
/// heading, so that the marks in it keep their marker.
///
/// Remark takes the other marker for a mark next to a mark with the same
/// marker, also when the marker reads back, as in `*a **b***`. The
/// wrapper writes each mark with its own marker first and reads the
/// markdown back with `parse`. When the marks read back the same, it
/// keeps the markdown. Otherwise it writes the node again and lets remark
/// choose the markers, as in `__a__*b*`, which reads as two marks.
///
/// The marks are written with the handlers made by `attentionHandler`
/// with the same `context`.
export function keepMarkerIn(
  handle: Handle,
  parse: (markdown: string) => MdastNode,
  context: MarkerContext
): Handle {
  const { ownMarkerOnly } = context
  return (node: MdastNode, parent, state, info) => {
    if (ownMarkerOnly.has(state) || !hasAttention(node))
      return handle(node, parent, state, info)

    ownMarkerOnly.add(state)
    let value: string
    try {
      value = handle(node, parent, state, info)
    } finally {
      ownMarkerOnly.delete(state)
    }

    let read: MdastNode[] | undefined
    try {
      read = parse(value).children
    } catch {
      read = undefined
    }
    if (read?.length === 1 && shape(read[0]!) === shape(node)) return value
    return handle(node, parent, state, info)
  }
}
