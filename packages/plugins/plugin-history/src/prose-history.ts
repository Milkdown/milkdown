import type { EditorHistory } from '@milkdown/core'
import type { Plugin } from '@milkdown/prose/state'

import { closeHistory, redo, undo } from '@milkdown/prose/history'

/// Make the editor history of `prosemirror-history`. `plugin` is its
/// ProseMirror plugin.
export function createProseHistory(plugin: Plugin): EditorHistory {
  // End the open group. It tells whether its undo step is still open.
  let endCurrent: (() => boolean) | null = null

  return {
    undo,
    redo,
    closeGroup: (tr) => (endCurrent ? tr : closeHistory(tr)),
    startGroup: () => {
      // The end of this group also ends the step of the group before it.
      const isStepOpen = endCurrent?.() ?? false
      // The plugin joins two changes at the same place when little time is
      // between them. It reads the time of the transactions, so each
      // change of the group gets the time of the start.
      const start = Date.now()
      let isFirst = true
      let isOpen = true
      const end = () => {
        isOpen = false
        if (endCurrent === end) endCurrent = null
        return isStepOpen || !isFirst
      }
      endCurrent = end

      return {
        add: (tr) => {
          if (!isOpen) return tr
          tr.setTime(start)
          if (!isFirst) return tr
          isFirst = false
          return closeHistory(tr)
        },
        end: (state) => {
          if (!isOpen) return null
          return end() ? closeHistory(state.tr) : null
        },
      }
    },
    plugins: [plugin],
  }
}
