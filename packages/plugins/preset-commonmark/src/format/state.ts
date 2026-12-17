import type { Ctx } from '@milkdown/ctx'
import type { EditorState } from '@milkdown/prose/state'

import { editorViewCtx } from '@milkdown/core'
import { isMarkActive } from '@milkdown/prose'
import { NodeSelection } from '@milkdown/prose/state'

import { emphasisSchema } from '../mark/emphasis'
import { inlineCodeSchema } from '../mark/inline-code'
import { linkSchema } from '../mark/link'
import { strongSchema } from '../mark/strong'
import { blockquoteSchema } from '../node/blockquote'
import { bulletListSchema } from '../node/bullet-list'
import { headingSchema } from '../node/heading'
import { orderedListSchema } from '../node/ordered-list'
import { findLink, type LinkInfo } from './link'

/// The format at a selection, for the nodes and marks of the commonmark
/// preset. It is what a toolbar needs to show its state. Read it with
/// [getCommonmarkFormat](#getcommonmarkformat).
export interface CommonmarkFormat {
  /// Whether the strong mark is active.
  strong: boolean
  /// Whether the emphasis mark is active.
  emphasis: boolean
  /// Whether the inline code mark is active.
  inlineCode: boolean
  /// The link at the selection, or `null`.
  link: LinkInfo | null
  /// The id of the block at the start of the selection, for example
  /// `paragraph`, `heading` or `code_block`. With a node selected, it is
  /// the id of that node.
  block: string
  /// The level of the heading at the start of the selection, or `null`
  /// when the block is not a heading.
  headingLevel: number | null
  /// The kind of the innermost list around the start of the selection, or
  /// `null`.
  list: 'bullet' | 'ordered' | null
  /// Whether the start of the selection is in a blockquote.
  blockquote: boolean
}

/// Read the [format](#commonmarkformat) at the selection.
///
/// A mark is active as `isMarkActive` of `@milkdown/kit/prose` tells: with
/// a caret, it is active when the next typed character gets it.
///
/// `state` is the state to read. Default: the state of the editor view.
/// Pass the state that a listener was given, when there is one.
///
/// A node or mark that was left out of the preset with `withoutGroups` is
/// never active.
///
/// ```typescript
/// const format = editor.action(getCommonmarkFormat)
/// boldButton.classList.toggle('active', format.strong)
/// ```
export function getCommonmarkFormat(
  ctx: Ctx,
  state: EditorState = ctx.get(editorViewCtx).state
): CommonmarkFormat {
  const { selection } = state
  const { $from } = selection
  const block =
    selection instanceof NodeSelection ? selection.node : $from.parent

  // A group of the preset can be left out with `withoutGroups`. The
  // schema then has no type for it, and its format is never active.
  const { nodes, marks } = state.schema
  const bulletList = nodes[bulletListSchema.id]
  const orderedList = nodes[orderedListSchema.id]
  const blockquoteType = nodes[blockquoteSchema.id]
  const linkType = marks[linkSchema.id]
  const isActive = (id: string) => {
    const type = marks[id]
    return !!type && isMarkActive(state, type)
  }
  let list: CommonmarkFormat['list'] = null
  let blockquote = false
  for (let depth = $from.depth; depth > 0; depth--) {
    const { type } = $from.node(depth)
    if (type === blockquoteType) blockquote = true
    else if (list) continue
    else if (type === bulletList) list = 'bullet'
    else if (type === orderedList) list = 'ordered'
  }

  return {
    strong: isActive(strongSchema.id),
    emphasis: isActive(emphasisSchema.id),
    inlineCode: isActive(inlineCodeSchema.id),
    link: (linkType && findLink(state, linkType)) ?? null,
    block: block.type.name,
    headingLevel:
      block.type === nodes[headingSchema.id] ? Number(block.attrs.level) : null,
    list,
    blockquote,
  }
}
