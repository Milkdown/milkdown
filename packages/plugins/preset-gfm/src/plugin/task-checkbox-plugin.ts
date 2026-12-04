import type { Node } from '@milkdown/prose/model'
import type { EditorView } from '@milkdown/prose/view'

import { listItemSchema } from '@milkdown/preset-commonmark'
import { findParent } from '@milkdown/prose'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { Decoration, DecorationSet } from '@milkdown/prose/view'
import { $command, $prose } from '@milkdown/utils'

import { withMeta } from '../__internal__'

const isTask = (node: Node) => node.attrs.checked != null

/// A command that checks or unchecks a task. The payload is the position
/// of the task, a list item. Without a payload, it is the innermost task
/// around the start of the selection. The command does nothing, and
/// returns `false`, when there is no task there.
export const toggleTaskCheckedCommand = $command(
  'ToggleTaskChecked',
  (ctx) => (pos?: number) => (state, dispatch) => {
    const type = listItemSchema.type(ctx)
    const isTaskItem = (node: Node) => node.type === type && isTask(node)

    let target = pos
    if (target == null)
      target = findParent(isTaskItem)(state.selection.$from)?.from
    if (target == null || target < 0 || target > state.doc.content.size)
      return false

    const node = state.doc.nodeAt(target)
    if (!node || !isTaskItem(node)) return false

    dispatch?.(
      state.tr.setNodeAttribute(target, 'checked', !node.attrs.checked)
    )
    return true
  }
)

withMeta(toggleTaskCheckedCommand, {
  displayName: 'Command<toggleTaskCheckedCommand>',
  group: 'ListItem',
})

const taskCheckboxKey = new PluginKey<DecorationSet>('MILKDOWN_TASK_CHECKBOX')

/// A prosemirror plugin that gives every task a checkbox to click. It is
/// not part of the `gfm` preset: the list item schema only writes
/// `data-item-type="task"` and `data-checked`, and leaves the checkbox to
/// the host. Use this plugin when the host has no checkbox of its own.
///
/// The checkbox is a native `<input type="checkbox">` with the class
/// `milkdown-task-checkbox`, at the start of the `<li>`. So it has the
/// role, the state and the hit area of a checkbox without any CSS. Its
/// accessible name is the text of the first block of the task. A click
/// checks or unchecks the task and leaves the selection where it is. A
/// checkbox that has the focus keeps it, so the keyboard works as well.
/// In a readonly editor the checkbox is disabled.
///
/// ```typescript
/// import { gfm, taskCheckboxPlugin } from '@milkdown/kit/preset/gfm'
///
/// Editor.make().use(commonmark).use(gfm).use(taskCheckboxPlugin).create()
/// ```
///
/// Do not use it together with the list item block component, which draws
/// its own label.
export const taskCheckboxPlugin = $prose((ctx) => {
  const type = listItemSchema.type(ctx)

  const CLASS_NAME = 'milkdown-task-checkbox'

  const createCheckbox =
    (checked: boolean, label: string) =>
    (view: EditorView, getPos: () => number | undefined) => {
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.className = CLASS_NAME
      input.checked = checked
      // The paragraph next to the checkbox does not name it.
      if (label) input.setAttribute('aria-label', label)
      input.disabled = !view.editable
      input.contentEditable = 'false'
      // Keep the focus and the selection of the editor.
      input.addEventListener('mousedown', (event) => event.preventDefault())
      input.addEventListener('click', (event) => {
        // The document owns the state. The checkbox is drawn again from it.
        event.preventDefault()
        const pos = getPos()
        if (pos == null || !view.editable) return
        // The checkbox is the first thing in the list item.
        const itemPos = pos - 1
        const item = view.state.doc.nodeAt(itemPos)
        if (!item || item.type !== type || !isTask(item)) return
        // A click with the mouse does not focus the checkbox, see above.
        // So a checkbox with the focus was reached with the keyboard.
        const focused = input.ownerDocument.activeElement === input
        view.dispatch(
          view.state.tr.setNodeAttribute(
            itemPos,
            'checked',
            !item.attrs.checked
          )
        )
        if (!focused) return
        // The checkbox was drawn again. Give the focus to the new one.
        const dom = view.nodeDOM(itemPos)
        if (dom instanceof HTMLElement)
          dom
            .querySelector<HTMLElement>(`:scope > input.${CLASS_NAME}`)
            ?.focus()
      })
      return input
    }

  const decorate = (doc: Node, editable: boolean) => {
    const decorations: Decoration[] = []
    doc.descendants((node, pos) => {
      if (node.type !== type || !isTask(node)) return
      const checked = Boolean(node.attrs.checked)
      const label = node.firstChild?.textContent ?? ''
      decorations.push(
        Decoration.widget(pos + 1, createCheckbox(checked, label), {
          side: -1,
          // A new key draws the checkbox again.
          key: `task-${checked}-${editable}-${label}`,
          ignoreSelection: true,
          stopEvent: () => true,
        })
      )
    })
    return DecorationSet.create(doc, decorations)
  }

  // Whether the view is editable is not part of the state, so the
  // decorations are made per view state, and kept while nothing changed.
  let cache: { doc: Node; editable: boolean; set: DecorationSet } | null = null
  let editable = true

  return new Plugin({
    key: taskCheckboxKey,
    view: (view) => {
      editable = view.editable
      return {
        update: (view) => {
          if (editable === view.editable) return
          editable = view.editable
          // The decorations depend on it. Ask the view to read them again.
          view.dispatch(view.state.tr.setMeta(taskCheckboxKey, editable))
        },
      }
    },
    props: {
      decorations: (state) => {
        if (cache?.doc !== state.doc || cache.editable !== editable)
          cache = {
            doc: state.doc,
            editable,
            set: decorate(state.doc, editable),
          }
        return cache.set
      },
    },
  })
})

withMeta(taskCheckboxPlugin, {
  displayName: 'Prose<taskCheckboxPlugin>',
  group: 'Prose',
})
