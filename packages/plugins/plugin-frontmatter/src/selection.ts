import type { MilkdownPlugin } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'

import { editorStateOptionsCtx, SchemaReady } from '@milkdown/core'
import { type EditorState, Selection } from '@milkdown/prose/state'

import { withMeta } from './__internal__/with-meta'

type StateOptions = Parameters<typeof EditorState.create>[0]
type StateOptionsOverride = (prev: StateOptions) => StateOptions

/// The position where the body of `doc` starts. It is the position after
/// the frontmatter, or `0` when the document has no frontmatter. The
/// first block of the body starts at this position.
///
/// ```typescript
/// const start = frontmatterBodyStart(view.state.doc)
/// const firstBlock = view.state.doc.nodeAt(start)
/// ```
///
/// The function finds the frontmatter by the name of its node type,
/// `frontmatter`, so it needs no ctx.
export function frontmatterBodyStart(doc: Node): number {
  const first = doc.firstChild
  return first && first.type.name === 'frontmatter' ? first.nodeSize : 0
}

/// The selection at the start of the body of `doc`. It is the first valid
/// selection after the frontmatter, as `Selection.atStart` gives it for a
/// document with no frontmatter. Usually it is a cursor at the start of
/// the first textblock of the body.
///
/// `Selection.atStart(doc)` puts the cursor in the frontmatter, because
/// the frontmatter is a textblock. Use this function when the cursor must
/// go to the text of the document.
export function frontmatterBodySelection(doc: Node): Selection {
  const start = frontmatterBodyStart(doc)
  return Selection.findFrom(doc.resolve(start), 1) ?? Selection.atStart(doc)
}

/// This plugin puts the first selection of a new editor state at the
/// start of the body, after the frontmatter. Without it, the cursor is in
/// the frontmatter after the editor is created.
///
/// The plugin changes `editorStateOptionsCtx`. So it also works for
/// `replaceAll(markdown, true)`, which makes a new state with these
/// options. It does not change a selection that the options give
/// already. When the plugin is removed, it stops its change.
export const frontmatterSelectionPlugin: MilkdownPlugin = (ctx) => {
  let active = true
  let previous: StateOptionsOverride | undefined
  let next: StateOptionsOverride | undefined

  return async () => {
    // After the config of the user, so a value that the config sets stays
    // in the chain.
    await ctx.wait(SchemaReady)
    ctx.update(editorStateOptionsCtx, (prev) => {
      previous = prev
      next = (options) => {
        const result = prev(options)
        if (!active || result.selection || !result.doc) return result
        return { ...result, selection: frontmatterBodySelection(result.doc) }
      }
      return next
    })

    return () => {
      active = false
      if (!ctx.isInjected(editorStateOptionsCtx)) return
      ctx.update(editorStateOptionsCtx, (current) =>
        current === next && previous ? previous : current
      )
    }
  }
}

withMeta(frontmatterSelectionPlugin, {
  displayName: 'Config<frontmatterSelection>',
  // The plugin changes a slice of another plugin. It injects no slice.
  kind: 'Config',
  target: 'frontmatterSelection',
  group: 'Frontmatter',
})
