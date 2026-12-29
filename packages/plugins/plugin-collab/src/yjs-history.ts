import type { EditorHistory } from '@milkdown/core'
import type { Command, EditorState } from '@milkdown/prose/state'
import type { UndoManager } from 'yjs'

import { yUndoPluginKey } from 'y-prosemirror'

const undoManagerOf = (state: EditorState): UndoManager | undefined =>
  yUndoPluginKey.getState(state)?.undoManager

/// Make the editor history of the undo manager of Yjs. `getState` gives the
/// current state of the editor. A reconnect can change the undo manager, so
/// each call reads it from the state.
export function createYjsHistory(getState: () => EditorState): EditorHistory {
  let endCurrent: (() => void) | null = null

  const run =
    (name: 'undo' | 'redo'): Command =>
    (state, dispatch) => {
      const manager = undoManagerOf(state)
      if (!manager) return false
      if (!(name === 'undo' ? manager.canUndo() : manager.canRedo()))
        return false
      // The binding dispatches the transaction of the change.
      if (!dispatch) return true
      // It is `null` when a peer already removed all that it would change.
      return manager[name]() !== null
    }

  return {
    undo: run('undo'),
    redo: run('redo'),
    closeGroup: (tr) => {
      if (!endCurrent) undoManagerOf(getState())?.stopCapturing()
      return tr
    },
    startGroup: () => {
      endCurrent?.()
      // The manager joins the changes that come in less than
      // `captureTimeout` milliseconds after each other. A reconnect can
      // change the manager while the group is open.
      let held: { manager: UndoManager; captureTimeout: number } | null = null
      const release = () => {
        if (!held) return
        held.manager.captureTimeout = held.captureTimeout
        held.manager.stopCapturing()
        held = null
      }
      const hold = () => {
        const manager = undoManagerOf(getState())
        if (manager === held?.manager) return
        release()
        if (!manager) return
        held = { manager, captureTimeout: manager.captureTimeout }
        manager.stopCapturing()
        manager.captureTimeout = Number.MAX_SAFE_INTEGER
      }
      const end = () => {
        if (endCurrent !== end) return
        endCurrent = null
        release()
      }
      endCurrent = end
      hold()

      return {
        add: (tr) => {
          if (endCurrent === end) hold()
          return tr
        },
        end: () => {
          end()
          return null
        },
      }
    },
  }
}
