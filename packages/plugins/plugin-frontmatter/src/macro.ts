import type { Ctx } from '@milkdown/ctx'

import { editorStateCtx, editorViewCtx } from '@milkdown/core'

import { frontmatterSchema } from './schema'

/// The frontmatter of a document.
export interface Frontmatter {
  /// The type of the mdast node: `yaml`, `toml`, or a custom one.
  format: string
  /// The text between the fences, as it is in the markdown.
  value: string
}

/// Get the frontmatter of the document. It is `null` when the document
/// has no frontmatter. An empty frontmatter (`---\n---`) gives the value
/// `''`.
///
/// The editor does not parse the value. Parse it with a YAML or TOML
/// library when you need the data.
///
/// ```typescript
/// const matter = editor.action(getFrontmatter())
/// if (matter?.format === 'yaml') console.log(matter.value)
/// ```
///
/// It also works on an editor created with `enableView(false)`. It
/// throws in an editor that does not use `frontmatterSchema`, such as an
/// editor without the `frontmatter` plugins.
export function getFrontmatter() {
  return (ctx: Ctx): Frontmatter | null => {
    // The view holds the current state when there is a view. A host can
    // call `view.updateState` and skip `editorStateCtx`.
    const state = ctx.isInjected(editorViewCtx)
      ? ctx.get(editorViewCtx).state
      : ctx.get(editorStateCtx)
    const node = state.doc.firstChild
    if (!node || node.type !== frontmatterSchema.type(ctx)) return null

    return { format: node.attrs.format as string, value: node.textContent }
  }
}
