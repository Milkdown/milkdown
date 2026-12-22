import type { NodeType } from '@milkdown/prose/model'
import type { Transaction } from '@milkdown/prose/state'

import { isHistoryTransaction } from '@milkdown/prose/history'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { ReplaceAroundStep } from '@milkdown/prose/transform'
import { $prose } from '@milkdown/utils'

import { withMeta } from './__internal__/with-meta'
import { frontmatterSchema } from './schema'

const key = new PluginKey('MILKDOWN_FRONTMATTER_TYPE_GUARD')

// Whether a step of `tr` puts a node of another type around the text of
// the frontmatter. `setBlockType` and `setNodeMarkup` make such a step: a
// replace around the content that replaces the node exactly. A replace
// of the node with other content is a `ReplaceStep`, and it is not taken.
function changesType(tr: Transaction, type: NodeType): boolean {
  return tr.steps.some((step, index) => {
    if (!(step instanceof ReplaceAroundStep)) return false
    const matter = tr.docs[index]!.firstChild
    if (matter?.type !== type) return false
    const size = matter.nodeSize
    if (step.from !== 0 || step.to !== size) return false
    if (step.gapFrom !== 1 || step.gapTo !== size - 1) return false
    return step.slice.content.firstChild?.type !== type
  })
}

/// This plugin keeps the type of the frontmatter node. A step that puts
/// a node of another type around the text of the frontmatter does not
/// apply.
///
/// `setBlockType` and `setNodeMarkup` with another node type make such a
/// step. Examples are the keys `Mod-Alt-0` to `Mod-Alt-6` and `Mod-Alt-c`
/// of the commonmark preset, and the commands of a toolbar or of host
/// code. Without this plugin, the text of the frontmatter goes into a
/// heading, a paragraph or a code block. A heading or a paragraph also
/// changes its line breaks to spaces.
///
/// The plugin uses `filterTransaction`. When a transaction has such a
/// step, the whole transaction does not apply, also for the blocks of the
/// body in the same selection, such as after select-all. The document and
/// the selection do not change. The command still returns `true`, because
/// it makes the change before the editor refuses it. A key of such a
/// command then does nothing. A transaction that another plugin appends
/// is filtered on its own.
///
/// These changes still apply:
///
/// - A change of the text or of the attributes, such as a new `format`.
/// - A replace of the node with other content, such as a delete, a
///   replace of the whole document, `setMarkdown`, a diff or a stream.
///   Host code can replace the node with a heading this way too.
/// - An undo or a redo of the history.
export const frontmatterTypeGuardPlugin = $prose((ctx) => {
  const type = frontmatterSchema.type(ctx)

  return new Plugin({
    key,
    filterTransaction: (tr) =>
      !tr.docChanged || isHistoryTransaction(tr) || !changesType(tr, type),
  })
})

withMeta(frontmatterTypeGuardPlugin, {
  displayName: 'Prose<frontmatterTypeGuard>',
  group: 'Frontmatter',
})
