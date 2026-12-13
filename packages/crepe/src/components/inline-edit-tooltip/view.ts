import type { PluginView } from '@milkdown/kit/prose/state'

import { TooltipProvider } from '@milkdown/kit/plugin/tooltip'
import { redo, undo } from '@milkdown/kit/prose/history'
import { keymap } from '@milkdown/kit/prose/keymap'
import { Schema } from '@milkdown/kit/prose/model'
import { EditorState, NodeSelection } from '@milkdown/kit/prose/state'
import { EditorView } from '@milkdown/kit/prose/view'
import { createApp, shallowRef, type App, type ShallowRef } from 'vue'

import { InlineEditTooltipComponent } from './component'

/// The options of a tooltip that edits the `value` attribute of an inline
/// node.
export interface InlineEditTooltipOptions {
  /// The name of the node type that the tooltip edits.
  nodeType: string
  /// The class of the content of the tooltip.
  className: string
  /// The icon of the confirm button.
  confirmIcon: string
}

/// A tooltip that shows when an inline node is selected as a node. It has
/// a one-line editor that holds the `value` attribute of the node and a
/// confirm button. Enter or the button writes the value to the node and
/// gives the focus back to the editor.
export class InlineEditTooltip implements PluginView {
  #content: HTMLElement
  #provider: TooltipProvider
  #dom: HTMLElement
  #innerView: ShallowRef<EditorView | null> = shallowRef(null)
  #updateValue: ShallowRef<() => void> = shallowRef(() => {})
  #app: App
  #options: InlineEditTooltipOptions

  constructor(view: EditorView, options: InlineEditTooltipOptions) {
    this.#options = options
    const content = document.createElement('div')
    content.className = options.className
    this.#content = content
    this.#app = createApp(InlineEditTooltipComponent, {
      confirmIcon: options.confirmIcon,
      innerView: this.#innerView,
      updateValue: this.#updateValue,
    })
    this.#app.mount(content)
    this.#provider = new TooltipProvider({
      debounce: 0,
      content: this.#content,
      shouldShow: this.#shouldShow,
      offset: 10,
      floatingUIOptions: {
        placement: 'bottom',
      },
    })
    this.#provider.update(view)
    this.#dom = document.createElement('div')
  }

  #onHide = () => {
    if (this.#innerView.value) {
      this.#innerView.value.destroy()
      this.#innerView.value = null
    }
  }

  #shouldShow = (view: EditorView) => {
    const shouldShow = () => {
      if (!view.editable) return false

      const { selection, schema } = view.state
      if (selection.empty) return false
      if (!(selection instanceof NodeSelection)) return false
      const node = selection.node
      if (node.type.name !== this.#options.nodeType) return false

      const textFrom = selection.from

      const paragraph = schema.nodes.paragraph!.create(
        null,
        schema.text(node.attrs.value)
      )

      const innerView = new EditorView(this.#dom, {
        state: EditorState.create({
          doc: paragraph,
          schema: new Schema({
            nodes: {
              doc: {
                content: 'block+',
              },
              paragraph: {
                content: 'inline*',
                group: 'block',
                parseDOM: [{ tag: 'p' }],
                toDOM() {
                  return ['p', 0]
                },
              },
              text: {
                group: 'inline',
              },
            },
          }),
          plugins: [
            keymap({
              'Mod-z': undo,
              'Mod-Z': redo,
              'Mod-y': redo,
              Enter: () => {
                this.#updateValue.value()
                return true
              },
            }),
          ],
        }),
      })

      this.#innerView.value = innerView
      this.#updateValue.value = () => {
        const { tr } = view.state
        tr.setNodeAttribute(textFrom, 'value', innerView.state.doc.textContent)
        view.dispatch(tr)
        requestAnimationFrame(() => {
          view.focus()
        })
      }
      return true
    }

    const show = shouldShow()
    if (!show) this.#onHide()
    return show
  }

  update = (view: EditorView, prevState?: EditorState) => {
    this.#provider.update(view, prevState)
  }

  destroy = () => {
    this.#app.unmount()
    this.#provider.destroy()
    this.#content.remove()
  }
}
