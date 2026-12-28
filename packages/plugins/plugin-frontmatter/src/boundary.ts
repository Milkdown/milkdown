import type { Node, NodeType } from '@milkdown/prose/model'
import type { Transaction } from '@milkdown/prose/state'

import { isSyncedChain } from '@milkdown/core'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import {
  Mapping,
  ReplaceAroundStep,
  ReplaceStep,
} from '@milkdown/prose/transform'
import { $prose } from '@milkdown/utils'

import { crossesEnd } from './__internal__/crosses-end'
import { bodyTextblockOf, toBody } from './__internal__/to-body'
import { withMeta } from './__internal__/with-meta'
import { frontmatterSchema } from './schema'

const key = new PluginKey('MILKDOWN_FRONTMATTER_BOUNDARY')

interface Merge {
  // Where the text of the frontmatter ends, in the last document.
  pos: number
  // The textblock of the body that was joined.
  block: Node
  // Whether the joined block was the last block. The doc node then got an
  // empty block to fill the body.
  last: boolean
}

// Find a step that joins a textblock of the body into the frontmatter.
// Such a step starts in the text of the frontmatter and ends in a
// textblock of the body. The rest of that textblock is then in the
// frontmatter. A later step can take it out again, as an undo does. So
// the check maps the end of the textblock to the last document.
function findMerge(
  trs: readonly Transaction[],
  type: NodeType,
  doc: Node
): Merge | null {
  const steps = trs.flatMap((tr) =>
    tr.steps.map((step, index) => ({ step, before: tr.docs[index]! }))
  )
  const matter = doc.firstChild
  if (matter?.type !== type) return null

  for (let index = 0; index < steps.length; index++) {
    const { step, before } = steps[index]!
    // A replace around a gap keeps the content of the gap. It is the
    // rest of the joined textblock.
    const to =
      step instanceof ReplaceAroundStep
        ? step.gapFrom
        : step instanceof ReplaceStep
          ? step.to
          : null
    if (to == null) continue
    const old = before.firstChild
    if (old?.type !== type) continue
    const { from } = step as ReplaceStep
    if (from < 1 || from >= old.nodeSize || to <= old.nodeSize) continue
    const $to = before.resolve(to)
    if (!$to.parent.isTextblock) continue

    const rest = new Mapping(steps.slice(index).map((s) => s.step.getMap()))
    const pos = rest.slice(1).map(from, -1)
    const joined = rest.map($to.end(), -1)
    if (joined >= matter.nodeSize) continue
    if (pos < 1 || pos >= matter.nodeSize - 1) continue
    return {
      pos,
      block: $to.parent,
      last: $to.after(1) === before.content.size,
    }
  }
  return null
}

/// This plugin keeps the text of the body out of the frontmatter when a
/// change deletes across the end of the frontmatter.
///
/// A selection from the text of the frontmatter into the body, then a
/// delete, a cut, typed text, a paste or a drop: ProseMirror joins the
/// textblock at the end of the selection into the frontmatter. This
/// plugin looks at each change. When text of the body is in the
/// frontmatter after a change, it splits the frontmatter again where its
/// own text ends. The rest goes into a new textblock of the type of the
/// joined block, after the frontmatter. So typed or pasted text is at the
/// start of the body.
///
/// When a composition of an input method starts with such a selection,
/// the plugin deletes the selection first. The composition then starts
/// at the cursor in the body. A change that comes from a composition is
/// not fixed, because a fix moves the text under the composition and the
/// input method breaks. If a composition still joins the body into the
/// frontmatter, the text stays in the frontmatter, as without this plugin.
///
/// Known limit: the plugin needs a body that can start with a textblock,
/// as `block+` does. With a doc node such as `frontmatter? blockquote+`,
/// the text of the body stays in the frontmatter, as without this plugin.
///
/// The plugin does not act on a remote change, or on
/// an undo of a collaboration binding.
///
/// The fix is part of the same change, so one undo takes back both. A
/// selection that covers the whole frontmatter, such as after select-all
/// or a click on the node, does not start in its text. Its change removes
/// the frontmatter, as before.
///
/// The new textblock has the type and the attributes of the joined
/// block, not its place: a joined list item comes back as its paragraph,
/// after the frontmatter.
export const frontmatterBoundaryPlugin = $prose((ctx) => {
  const type = frontmatterSchema.type(ctx)

  return new Plugin({
    key,
    props: {
      handleDOMEvents: {
        // An input method needs a cursor. Delete a selection across the
        // end of the frontmatter before the composition starts, so the
        // composition starts at the cursor in the body.
        compositionstart: (view) => {
          // ProseMirror asks this handler also when the view is not
          // editable.
          if (!view.editable || !crossesEnd(view.state, type)) return false
          // When the delete leaves no text of the body to hold the
          // cursor, the cursor goes into an empty block of the body in
          // the same change.
          const tr = view.state.tr.deleteSelection()
          toBody(tr, type)
          view.dispatch(tr)
          return false
        },
      },
    },
    appendTransaction: (trs, _oldState, newState) => {
      if (!trs.some((tr) => tr.docChanged)) return null
      if (trs.some(isSyncedChain)) return null
      // A fix moves the text under a composition, and the input method
      // breaks. A change of a composition stays as it is.
      if (trs.some((tr) => tr.getMeta('composition') != null)) return null
      const merge = findMerge(trs, type, newState.doc)
      if (!merge) return null
      const { pos, block, last } = merge

      // `canSplit` refuses an isolating node, so the split is tried. A
      // block type that cannot hold the text is not one of the
      // choices. The second one is the textblock that the body can
      // start with.
      const fallback = bodyTextblockOf(newState.doc, type)
      const choices = [block.type, fallback]
      for (const choice of choices) {
        if (!choice?.isTextblock) continue
        const attrs = choice === block.type ? block.attrs : null
        let tr: Transaction
        try {
          tr = newState.tr.split(pos, 1, [{ type: choice, attrs }])
        } catch {
          // The doc node does not allow this type after the frontmatter.
          continue
        }
        // The empty block that filled the body is not needed now.
        const filler = tr.doc.lastChild!
        if (
          last &&
          tr.doc.childCount === 3 &&
          filler.isTextblock &&
          !filler.content.size
        )
          tr.delete(tr.doc.content.size - filler.nodeSize, tr.doc.content.size)
        return tr
      }
      return null
    },
  })
})

withMeta(frontmatterBoundaryPlugin, {
  displayName: 'Prose<frontmatterBoundary>',
  group: 'Frontmatter',
})
