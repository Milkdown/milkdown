import type { Ctx } from '@milkdown/ctx'
import type { Node, NodeType } from '@milkdown/prose/model'
import type { Transaction } from '@milkdown/prose/state'

import { $ctx } from '@milkdown/utils'

import { withMeta } from './__internal__'
import { swap } from './utils'

/// @internal
export type ShouldSyncNode = (context: {
  prevNode: Node
  nextNode: Node
  ctx: Ctx
  tr: Transaction
  text: string
}) => boolean

/// @internal
export interface SyncNodePlaceholder {
  hole: string
  punctuation: string
  char: string
}

/// @internal
export interface InlineSyncConfig {
  placeholderConfig: SyncNodePlaceholder
  shouldSyncNode: ShouldSyncNode
  globalNodes: Array<NodeType | string>
  movePlaceholder: (placeholderToMove: string, text: string) => string
}

// Whether a text node can hold a marker. The text of a code span is literal.
function canHoldMarker(node: Node) {
  return node.isText && !node.marks.some((mark) => mark.type.spec.code)
}

// Whether the user is in the middle of typing a strong mark, such as
// `**text*` before the last `*`. The parser reads such text as a literal `*`
// and an emphasis. If the sync applies it, the next `*` makes `*text*` in
// front of the cursor, and the emphasis input rule converts it. Thus the
// strong mark becomes an emphasis.
//
// The opening pair is two markers in one text node of the textblock. The
// strong mark can hold other marks, such as an emphasis that the input rule
// made, so the pair can be in a text node before the one at the cursor. A
// marker in a code span or in an inline node, such as an MDX JSX element, is
// never a part of the pair.
//
// The check uses the text that the parser gives. That text is the typed text
// without the last marker and without one marker of the opening pair. Text
// such as `*2**3*` or `**a*b**` also ends like a half-typed strong mark, but
// the parser reads it correctly, so it syncs.
function isHalfTypedStrong(prevNode: Node, nextNode: Node, tr: Transaction) {
  const { $from } = tr.selection
  if ($from.parent !== prevNode) return false

  const typed = $from.nodeBefore
  if (!typed || !canHoldMarker(typed)) return false

  const marker = typed.text?.at(-1)
  if (marker !== '*' && marker !== '_') return false

  // Build the text before the cursor in one pass. `textBetween` starts again
  // from the first child on each call, so do not call it for each child.
  // `textContent` also gives the text of an inline node.
  const offset = $from.parentOffset
  let before = ''
  let opening = -1
  prevNode.forEach((child, pos) => {
    if (pos >= offset) return
    const text = child.isText
      ? (child.text ?? '').slice(0, offset - pos)
      : child.textContent
    if (canHoldMarker(child)) {
      const pair = text.lastIndexOf(marker + marker)
      if (pair >= 0) opening = before.length + pair
    }
    before += text
  })
  if (opening < 0) return false

  const after = prevNode.textBetween(offset, prevNode.content.size)
  return (
    nextNode.textContent ===
    before.slice(0, opening) + before.slice(opening + 1, -1) + after
  )
}

/// @internal
export const defaultConfig: InlineSyncConfig = {
  placeholderConfig: {
    hole: '∅',
    punctuation: '⁂',
    char: '∴',
  },
  globalNodes: ['footnote_definition'],
  shouldSyncNode: ({ prevNode, nextNode, tr }) =>
    prevNode.inlineContent &&
    nextNode &&
    // A changed node type does not sync.
    prevNode.type === nextNode.type &&
    // Two equal nodes need no modification.
    !prevNode.eq(nextNode) &&
    // A half-typed strong mark syncs when the user types the next character.
    !isHalfTypedStrong(prevNode, nextNode, tr),
  movePlaceholder: (placeholderToMove: string, text: string) => {
    const symbolsNeedToMove = ['*', '_']

    let index = text.indexOf(placeholderToMove)
    while (
      symbolsNeedToMove.includes(text[index - 1] || '') &&
      symbolsNeedToMove.includes(text[index + 1] || '')
    ) {
      text = swap(text, index, index + 1)
      index = index + 1
    }

    return text
  },
}

/// A slice that contains the inline sync config. You can set value to this
/// slice to change the config.
///
/// ```typescript
/// ctx.update(inlineSyncConfigCtx, (prevCfg) => ({
///   ...prevCfg,
///   // your config
/// }));
/// ```
///
/// Read the default config
/// [here](https://github.com/Milkdown/milkdown/blob/main/packages/plugin-automd/src/config.ts).
export const inlineSyncConfig = $ctx<InlineSyncConfig, 'inlineSyncConfig'>(
  defaultConfig,
  'inlineSyncConfig'
)

withMeta(inlineSyncConfig, {
  displayName: 'Ctx<inlineSyncConfig>',
  group: 'Prose',
})
