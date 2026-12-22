import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { $prose } from '@milkdown/kit/utils'

import { withMeta } from '../utils'

const key = new PluginKey('CREPE_FOCUS_SELECTION')

/// Put the selection of the state on the page when the editor gets the
/// focus from the keyboard.
///
/// A button of the top bar or the toolbar keeps the focus after a
/// keyboard activation, and its command can move the selection or change
/// the document around it. When the focus comes back with Tab, the browser
/// restores the DOM selection that the editor had before, and prosemirror
/// reads that back into the state. The text that is typed next lands at
/// the old place. A change of the document alone is enough: a bold command
/// keeps the selection, but it draws the selected text again, so the DOM
/// selection that the browser keeps no longer covers it.
///
/// A focus from a pointer is left alone: the press places the caret.
export const focusSelection = $prose(() => {
  // The selection or the document changed while the editor had no focus.
  let stale = false
  // A press of a pointer on the editor is on its way to focus it.
  let pressing = false
  let timer: ReturnType<typeof setTimeout> | undefined

  return new Plugin({
    key,
    view: () => ({
      update: (view, prevState) => {
        if (view.hasFocus()) return
        if (
          prevState.doc !== view.state.doc ||
          !prevState.selection.eq(view.state.selection)
        )
          stale = true
      },
      destroy: () => {
        clearTimeout(timer)
      },
    }),
    props: {
      handleDOMEvents: {
        mousedown: () => {
          // The focus that a press gives comes in the same task as its
          // `mousedown`.
          pressing = true
          clearTimeout(timer)
          timer = setTimeout(() => {
            pressing = false
          })
          return false
        },
        focus: (view) => {
          if (!stale) return false
          stale = false
          if (pressing) return false
          view.focus()
          return false
        },
      },
    },
  })
})

withMeta(focusSelection, {
  displayName: 'Prose<focusSelection>',
  group: 'Crepe',
})
