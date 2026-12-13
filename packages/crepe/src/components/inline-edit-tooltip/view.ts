import type { PluginView } from '@milkdown/kit/prose/state'

import { TooltipProvider } from '@milkdown/kit/plugin/tooltip'
import { posToDOMRect } from '@milkdown/kit/prose'
import { redo, undo } from '@milkdown/kit/prose/history'
import { keymap } from '@milkdown/kit/prose/keymap'
import { Schema } from '@milkdown/kit/prose/model'
import { EditorState, NodeSelection, Plugin } from '@milkdown/kit/prose/state'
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
  /// The name of the confirm button. A screen reader reads it, and it is
  /// the title of the button. The button has no name when it is not set.
  confirmLabel?: string
  /// Checks a value before it is written. A value that does not pass is
  /// not written: the tooltip stays open with the text in it, and shows
  /// `invalidText`. Every value is written when it is not set.
  validate?: (value: string) => boolean
  /// The message of a value that does not pass `validate`.
  invalidText?: string
  /// When it is true, a value that is the same as the one of the node
  /// writes nothing. The focus still goes back to the editor.
  skipUnchanged?: boolean
  /// When it is true, Escape in the tooltip closes it without writing and
  /// gives the focus back to the editor. The node stays selected.
  closeOnEscape?: boolean
}

const innerSchema = () =>
  new Schema({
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
  })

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
  #invalid: ShallowRef<boolean> = shallowRef(false)
  #app: App
  #options: InlineEditTooltipOptions

  constructor(view: EditorView, options: InlineEditTooltipOptions) {
    this.#options = options
    const content = document.createElement('div')
    content.className = options.className
    this.#content = content
    this.#app = createApp(InlineEditTooltipComponent, {
      confirmIcon: options.confirmIcon,
      confirmLabel: options.confirmLabel,
      invalidText: options.validate ? (options.invalidText ?? '') : undefined,
      innerView: this.#innerView,
      updateValue: this.#updateValue,
      invalid: this.#invalid,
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

  /// Whether the tooltip is open.
  get isOpen() {
    return this.#content.dataset.show === 'true'
  }

  #onHide = () => {
    this.#setInvalid(false)
    if (this.#innerView.value) {
      this.#innerView.value.destroy()
      this.#innerView.value = null
    }
  }

  #setInvalid = (invalid: boolean) => {
    if (this.#invalid.value === invalid) return
    this.#invalid.value = invalid
    if (invalid) this.#content.dataset.invalid = 'true'
    else delete this.#content.dataset.invalid
    const innerView = this.#innerView.value
    // The attributes of the inner editor are read again.
    if (innerView && !innerView.isDestroyed)
      innerView.updateState(innerView.state)
  }

  // Makes the inner editor for the selected node. It is false when the
  // selection is not on a node that the tooltip edits.
  #open = (view: EditorView) => {
    if (!view.editable) return false

    const { selection, schema } = view.state
    if (selection.empty) return false
    if (!(selection instanceof NodeSelection)) return false
    const node = selection.node
    if (node.type.name !== this.#options.nodeType) return false

    const textFrom = selection.from
    const { validate, skipUnchanged, closeOnEscape } = this.#options

    const value = node.attrs.value as string
    // A text node can not be empty.
    const paragraph = schema.nodes.paragraph!.create(
      null,
      value ? schema.text(value) : null
    )

    // A changed text is not the one that was found invalid anymore.
    const clearInvalid = new Plugin({
      view: () => ({
        update: (inner, prevState) => {
          if (!inner.state.doc.eq(prevState.doc)) this.#setInvalid(false)
        },
      }),
    })

    this.#setInvalid(false)
    this.#innerView.value?.destroy()
    const innerView = new EditorView(this.#dom, {
      state: EditorState.create({
        doc: paragraph,
        schema: innerSchema(),
        plugins: [
          keymap({
            'Mod-z': undo,
            'Mod-Z': redo,
            'Mod-y': redo,
            Enter: () => {
              this.#updateValue.value()
              return true
            },
            ...(closeOnEscape
              ? {
                  Escape: () => {
                    this.close(view)
                    return true
                  },
                }
              : null),
          }),
          ...(validate ? [clearInvalid] : []),
        ],
      }),
      ...(validate
        ? {
            attributes: (): Record<string, string> =>
              this.#invalid.value ? { 'aria-invalid': 'true' } : {},
          }
        : null),
    })

    this.#innerView.value = innerView
    this.#updateValue.value = () => {
      const value = innerView.state.doc.textContent
      if (validate && !validate(value)) {
        this.#setInvalid(true)
        return
      }
      const current = view.state.doc.nodeAt(textFrom)
      if (!(skipUnchanged && current?.attrs.value === value)) {
        const { tr } = view.state
        tr.setNodeAttribute(textFrom, 'value', value)
        view.dispatch(tr)
      }
      requestAnimationFrame(() => {
        view.focus()
      })
    }
    return true
  }

  #shouldShow = (view: EditorView) => {
    const show = this.#open(view)
    if (!show) this.#onHide()
    return show
  }

  /// Opens the tooltip again for the selected node, after it was closed
  /// with `close`. It is false when the selection is not on a node that
  /// the tooltip edits.
  reopen = (view: EditorView) => {
    if (!this.#open(view)) return false
    const { from, to } = view.state.selection
    this.#provider.show(
      { getBoundingClientRect: () => posToDOMRect(view, from, to) },
      view
    )
    return true
  }

  /// Closes the tooltip without writing, and gives the focus back to the
  /// editor. The selection does not change.
  close = (view: EditorView) => {
    this.#provider.hide()
    this.#onHide()
    view.focus()
  }

  update = (view: EditorView, prevState?: EditorState) => {
    this.#provider.update(view, prevState)
  }

  destroy = () => {
    this.#onHide()
    this.#app.unmount()
    this.#provider.destroy()
    this.#content.remove()
  }
}
