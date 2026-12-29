import type { Ctx } from '@milkdown/ctx'
import type { EditorState } from '@milkdown/prose/state'

import { getState } from './get-state'

/// Get outline of the editor.
/// It also works on an editor created with `enableView(false)`.
///
/// The document does not have the id of a heading. A ProseMirror plugin
/// gives the ids with a `headingIds` property in its spec: a function that
/// gets the state and returns a map from the position of a heading to its
/// id. `syncHeadingIdPlugin` of `@milkdown/preset-commonmark` has this
/// property. The id is an empty string when no plugin gives one, and for a
/// heading with no text.
export function outline() {
  return (ctx: Ctx): Array<{ text: string; level: number; id: string }> => {
    const data: { text: string; level: number; id: string }[] = []
    const state = getState(ctx)
    const ids = headingIdsOf(state)
    state.doc.descendants((node, pos) => {
      if (node.type.name === 'heading' && node.attrs.level)
        data.push({
          text: node.textContent,
          level: node.attrs.level,
          id: ids?.get(pos) ?? '',
        })
    })
    return data
  }
}

function headingIdsOf(state: EditorState) {
  for (const { spec } of state.plugins) {
    const read = spec.headingIds as
      | ((state: EditorState) => ReadonlyMap<number, string>)
      | undefined
    if (read) return read(state)
  }
  return undefined
}
