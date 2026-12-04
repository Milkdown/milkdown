import type { Ctx } from '@milkdown/ctx'

import { getState } from './get-state'

/// Get outline of the editor.
/// It also works on an editor created with `enableView(false)`. Without a
/// view, plugin views never run, so an id that a plugin view would set
/// stays empty.
export function outline() {
  return (ctx: Ctx): Array<{ text: string; level: number; id: string }> => {
    const data: { text: string; level: number; id: string }[] = []
    const doc = getState(ctx).doc
    doc.descendants((node) => {
      if (node.type.name === 'heading' && node.attrs.level)
        data.push({
          text: node.textContent,
          level: node.attrs.level,
          id: node.attrs.id,
        })
    })
    return data
  }
}
