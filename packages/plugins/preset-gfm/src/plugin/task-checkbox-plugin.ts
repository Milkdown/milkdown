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
/// checkbox that has the focus keeps it when it is toggled, so the
/// keyboard works as well. It does not keep the focus when something else
/// checks or unchecks its task, a command for example. In a readonly
/// editor the checkbox is disabled.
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
  const isTaskItem = (node: Node | null | undefined): node is Node =>
    node?.type === type && isTask(node)

  // Make the checkbox show the task `node`.
  const render = (input: HTMLInputElement, node: Node, editable: boolean) => {
    input.checked = Boolean(node.attrs.checked)
    input.disabled = !editable
    // The paragraph next to the checkbox does not name it.
    const label = node.firstChild?.textContent
    if (label) input.setAttribute('aria-label', label)
    else input.removeAttribute('aria-label')
  }

  const createCheckbox =
    (node: Node) => (view: EditorView, getPos: () => number | undefined) => {
      // The checkbox is the first thing in the list item.
      const itemPos = () => {
        const pos = getPos()
        return pos == null ? null : pos - 1
      }
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.className = CLASS_NAME
      input.contentEditable = 'false'
      render(input, node, view.editable)
      // Keep the focus and the selection of the editor.
      input.addEventListener('mousedown', (event) => event.preventDefault())
      input.addEventListener('click', () => {
        const pos = itemPos()
        const item = pos == null ? null : view.state.doc.nodeAt(pos)
        try {
          if (pos == null || !isTaskItem(item) || !view.editable) return
          // A click with the mouse does not focus the checkbox, see above.
          // So a checkbox with the focus was reached with the keyboard.
          const focused = input.ownerDocument.activeElement === input
          view.dispatch(
            view.state.tr.setNodeAttribute(pos, 'checked', !item.attrs.checked)
          )
          // The list item was drawn again, and the checkbox moved into the
          // new one. That takes the focus away.
          if (focused && input.isConnected) input.focus()
        } finally {
          // The document owns the state, and the browser has already changed
          // the checkbox. Put it back when the document did not follow, also
          // when the dispatch threw.
          const now = itemPos()
          const current = now == null ? null : view.state.doc.nodeAt(now)
          if (isTaskItem(current))
            input.checked = Boolean(current.attrs.checked)
        }
      })
      return input
    }

  const decorate = (doc: Node) => {
    const decorations: Decoration[] = []
    doc.descendants((node, pos) => {
      if (!isTaskItem(node)) return
      decorations.push(
        Decoration.widget(pos + 1, createCheckbox(node), {
          side: -1,
          // One key for all: a checkbox is kept, and not drawn again, when
          // its task changes.
          key: 'task',
          ignoreSelection: true,
          stopEvent: () => true,
        })
      )
    })
    return DecorationSet.create(doc, decorations)
  }

  // Bring the checkboxes that were kept up to date.
  const sync = (view: EditorView) => {
    view.state.doc.descendants((node, pos) => {
      if (!isTaskItem(node)) return
      const dom = view.nodeDOM(pos)
      if (!(dom instanceof HTMLElement)) return
      const input = dom.querySelector<HTMLInputElement>(
        `:scope > input.${CLASS_NAME}`
      )
      if (input) render(input, node, view.editable)
    })
  }

  return new Plugin({
    key: taskCheckboxKey,
    state: {
      init: (_, state) => decorate(state.doc),
      apply: (tr, set) => (tr.docChanged ? decorate(tr.doc) : set),
    },
    view: (view) => {
      // Whether the view is editable is not part of the state.
      let editable = view.editable
      return {
        update: (view, prevState) => {
          if (view.state.doc === prevState.doc && editable === view.editable)
            return
          editable = view.editable
          sync(view)
        },
      }
    },
    props: {
      decorations: (state) => taskCheckboxKey.getState(state),
    },
  })
})

withMeta(taskCheckboxPlugin, {
  displayName: 'Prose<taskCheckboxPlugin>',
  group: 'Prose',
})
