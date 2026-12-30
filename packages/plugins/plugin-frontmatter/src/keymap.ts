import type { Ctx } from '@milkdown/ctx'
import type { NodeType, ResolvedPos } from '@milkdown/prose/model'
import type { Command } from '@milkdown/prose/state'

import { browser } from '@milkdown/prose'
import { undoInputRule } from '@milkdown/prose/inputrules'
import { Selection, TextSelection } from '@milkdown/prose/state'
import { $shortcut } from '@milkdown/utils'

import { withMeta } from './__internal__/with-meta'
import { frontmatterSchema } from './schema'

// Whether a backward join from `$cursor` goes into the frontmatter. It
// looks for the cut as `joinBackward` of prosemirror-commands does: the
// first ancestor that has a node before the cursor's branch. It stops at
// an isolating node, such as a table cell.
function joinsIntoFrontmatter($cursor: ResolvedPos, type: NodeType) {
  if ($cursor.parent.type.spec.isolating) return false
  for (let depth = $cursor.depth - 1; depth >= 0; depth--) {
    const index = $cursor.index(depth)
    if (index > 0)
      return depth === 0 && $cursor.node(0).child(index - 1).type === type
    if ($cursor.node(depth).type.spec.isolating) return false
  }
  return false
}

// `plain` is true for the Backspace key with no modifier.
function backspace(ctx: Ctx, plain: boolean): Command {
  return (state, dispatch) => {
    // The core keymap binds `undoInputRule` only to the plain Backspace.
    // For that key, it gives the text of an input rule back first, also
    // for the rule that makes a frontmatter. The other keys do not undo
    // an input rule, so this handler runs for them.
    if (plain && undoInputRule(state)) return false
    const { selection, doc } = state
    if (!(selection instanceof TextSelection) || !selection.$cursor)
      return false
    const $cursor = selection.$cursor
    if ($cursor.parentOffset !== 0) return false
    const type = frontmatterSchema.type(ctx)
    const frontmatter = doc.firstChild
    if (frontmatter?.type !== type) return false

    // An empty frontmatter goes away.
    if ($cursor.parent === frontmatter) {
      if (frontmatter.content.size > 0) return false
      if (dispatch) {
        const tr = state.tr.delete(0, frontmatter.nodeSize)
        dispatch(tr.setSelection(Selection.atStart(tr.doc)).scrollIntoView())
      }
      return true
    }

    if (!joinsIntoFrontmatter($cursor, type)) return false
    if (!dispatch) return true

    const end = frontmatter.nodeSize - 1
    const tr = state.tr
    // An empty paragraph with a block after it goes away, as at other
    // places. The other blocks stay as they are.
    const block = $cursor.parent
    if (
      $cursor.depth === 1 &&
      block.content.size === 0 &&
      block.type === doc.type.contentMatch.defaultType &&
      doc.childCount > 2
    )
      tr.delete($cursor.before(), $cursor.after())
    dispatch(
      tr.setSelection(TextSelection.create(tr.doc, end)).scrollIntoView()
    )
    return true
  }
}

const BACKSPACE_KEYS = [
  'Backspace',
  'Mod-Backspace',
  'Shift-Backspace',
  ...(browser.mac ? ['Ctrl-h', 'Alt-Backspace', 'Ctrl-Alt-Backspace'] : []),
]

/// The keymap that keeps the body out of the frontmatter. It handles
/// Backspace, and the other keys of the base keymap that delete
/// backward, such as `Mod-Backspace`.
///
/// At the start of the first textblock of the body, the base keymap
/// joins the textblock into the frontmatter. With this keymap that does
/// not happen:
///
/// - The keymaps of other blocks still run first: a heading becomes a
///   lower heading or a paragraph, and a list item leaves its list. They
///   run first because the keymaps of one priority run in the order of
///   use, and the `frontmatter` plugins come after the commonmark
///   preset. The keymap of a plugin that is used after this one runs
///   after it.
/// - An empty paragraph with another block after it goes away. The
///   cursor goes to the end of the frontmatter.
/// - In all other cases, only the cursor goes to the end of the
///   frontmatter. The base keymap would join the block, or select the
///   frontmatter when the block cannot join, such as a paragraph that
///   starts with an image.
///
/// In an empty frontmatter, Backspace removes the frontmatter and puts the
/// cursor at the start of the body. This is one change, and undo brings
/// the frontmatter back. In a frontmatter with text, Backspace at the
/// start does nothing, as before.
///
/// Right after an input rule, the plain Backspace still gives the typed
/// text back. The other keys do not, as without this plugin: right after
/// the rule that makes a frontmatter, they remove the empty frontmatter.
/// Delete at the end of the frontmatter needs no handler: the base
/// keymap does not join an isolating node.
export const frontmatterKeymap = $shortcut((ctx) =>
  Object.fromEntries(
    BACKSPACE_KEYS.map((key) => [key, backspace(ctx, key === 'Backspace')])
  )
)

withMeta(frontmatterKeymap, {
  displayName: 'Keymap<frontmatter>',
  target: 'frontmatter',
  group: 'Frontmatter',
})
