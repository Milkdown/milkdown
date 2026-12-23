import type { Node } from '@milkdown/prose/model'

/// The serializer writes a heading of level 1 or 2 that holds a break as a
/// setext heading, which can hold a break. It writes a heading of level 3 to 6
/// as an ATX heading, which is one line. A break becomes a space there.
export const isOneLineHeading = (node: Node) =>
  node.type.name === 'heading' && Number(node.attrs.level) >= 3
