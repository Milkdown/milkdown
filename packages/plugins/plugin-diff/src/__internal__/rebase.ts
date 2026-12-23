import type { Node } from '@milkdown/prose/model'

import type { DiffConfig } from '../types'

function matches(a: Node, b: Node, ignore?: DiffConfig['ignoreAttrs']) {
  if (a.eq(b)) return true
  const keys = ignore?.[a.type.name]
  if (!keys || a.type !== b.type || !a.content.eq(b.content)) return false
  const attrs = { ...a.attrs }
  for (const key of keys) attrs[key] = b.attrs[key]
  return b.hasMarkup(a.type, attrs, a.marks)
}

// Yjs can replace the whole document in one step. Its step map cannot
// identify which blocks changed. Compare complete blocks on both sides.
function unchanged(base: Node, next: Node, ignore?: DiffConfig['ignoreAttrs']) {
  const count = Math.min(base.childCount, next.childCount)
  let prefix = 0
  let suffix = 0
  for (let i = 0; i < count; i++) {
    const child = base.child(i)
    if (!matches(child, next.child(i), ignore)) break
    prefix += child.nodeSize
  }
  for (let i = 1; i <= count; i++) {
    const child = base.child(base.childCount - i)
    if (!matches(child, next.child(next.childCount - i), ignore)) break
    suffix += child.nodeSize
  }
  return { prefix, suffix }
}

// Join the changed head of one document to the changed tail of the other.
// If no unchanged block boundary separates the edits, stop the review.
export function rebaseTarget(
  base: Node,
  incoming: Node,
  target: Node,
  ignore: DiffConfig['ignoreAttrs']
) {
  if (base.eq(incoming)) return target
  if (!base.sameMarkup(incoming) || !base.sameMarkup(target)) return null

  const size = base.content.size
  const remote = unchanged(base, incoming)
  // Repeated blocks can make a deletion or insertion ambiguous.
  if (remote.prefix + remote.suffix > Math.min(size, incoming.content.size))
    return null
  const review = unchanged(base, target, ignore)
  if (review.prefix + review.suffix > Math.min(size, target.content.size))
    return null
  const before = remote.suffix + review.prefix >= size
  const after = remote.prefix + review.suffix >= size
  if (before === after) return null

  const head = before ? incoming : target
  const tail = before ? target : incoming
  const shared = before ? remote.suffix : review.suffix
  const content = head.content
    .cut(0, head.content.size - shared)
    .append(tail.content.cut(size - shared))
  return base.type.validContent(content) ? base.copy(content) : null
}
