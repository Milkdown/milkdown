import type { Node } from '@milkdown/kit/prose/model'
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

/// The texts of the tooltip.
export type InlineEditTooltipTexts = Pick<
  InlineEditTooltipOptions,
  'confirmLabel' | 'invalidText'
>

// The schema of the inner editor: text only. What is pasted into it has
// no node of the document, so all of it is in the text that is written.
const innerSchema = new Schema({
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
///
/// What is typed in the tooltip stays while the document changes around
/// the node. A change of the value of the node from elsewhere replaces
/// it. The tooltip closes when the editor is not editable anymore, and
/// it writes nothing then.
export class InlineEditTooltip implements PluginView {
  #content: HTMLElement
  #provider: TooltipProvider
  #dom: HTMLElement
  #innerView: ShallowRef<EditorView | null> = shallowRef(null)
  #updateValue: ShallowRef<() => void> = shallowRef(() => {})
  #invalid: ShallowRef<boolean> = shallowRef(false)
  #app: App
  #options: InlineEditTooltipOptions
  #texts: InlineEditTooltipTexts
  // The node that the inner editor is for.
  #node: Node | null = null
  // The node whose tooltip was closed with `close`. The tooltip does
  // not open for it by itself.
  #dismissed: Node | null = null
  #editable: boolean

  constructor(view: EditorView, options: InlineEditTooltipOptions) {
    this.#options = options
    this.#editable = view.editable
    const content = document.createElement('div')
    content.className = options.className
    this.#content = content
    this.#texts = {
      confirmLabel: options.confirmLabel,
      invalidText: options.invalidText,
    }
    this.#app = this.#mount()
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

  #mount = () => {
    const options = this.#options
    const app = createApp(InlineEditTooltipComponent, {
      confirmIcon: options.confirmIcon,
      confirmLabel: this.#texts.confirmLabel,
      invalidText: options.validate
        ? (this.#texts.invalidText ?? '')
        : undefined,
      innerView: this.#innerView,
      updateValue: this.#updateValue,
      invalid: this.#invalid,
    })
    app.mount(this.#content)
    return app
  }

  /// Set the texts of the tooltip again, when the locale changes. The
  /// tooltip is mounted again with them. What it shows is kept outside
  /// of its component, so an open tooltip stays as it is. The inner
  /// editor moves to the new mount, which takes the focus from it, so
  /// the focus is given back.
  setTexts = (texts: InlineEditTooltipTexts) => {
    this.#texts = { ...this.#texts, ...texts }
    const focused = this.#innerView.value?.hasFocus() ?? false
    this.#app.unmount()
    this.#app = this.#mount()
    if (focused) this.#innerView.value?.focus()
  }

  /// Whether the tooltip is open.
  get isOpen() {
    return this.#content.dataset.show === 'true'
  }

  #onHide = () => {
    this.#setInvalid(false)
    this.#node = null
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

  // The selected node, when it is one that the tooltip edits.
  #target = (view: EditorView) => {
    const { selection } = view.state
    if (!(selection instanceof NodeSelection)) return null
    const { node, from: pos } = selection
    return node.type.name === this.#options.nodeType ? { node, pos } : null
  }

  // Whether `node` is `known` after a change. A change in the text
  // around a node keeps the node as it is. A change that makes the node
  // again, such as one from another user, keeps its value.
  #isSame = (node: Node, known: Node | null, docChanged: boolean) =>
    known != null &&
    (node === known || (docChanged && node.attrs.value === known.attrs.value))

  // Makes the inner editor for the selected node. It is false when the
  // selection is not on a node that the tooltip edits, or when the
  // tooltip of the node was closed and `force` is not set.
  #open = (view: EditorView, prevState?: EditorState, force = false) => {
    if (!view.editable) return false

    const target = this.#target(view)
    if (!target) {
      this.#dismissed = null
      return false
    }
    const { node } = target
    const docChanged = !!prevState && !prevState.doc.eq(view.state.doc)
    if (!force && this.#isSame(node, this.#dismissed, docChanged)) {
      this.#dismissed = node
      return false
    }
    this.#dismissed = null
    // The inner editor keeps what is typed in it.
    if (this.#innerView.value && this.#isSame(node, this.#node, docChanged)) {
      this.#node = node
      return true
    }

    const { validate, skipUnchanged, closeOnEscape } = this.#options

    const value = node.attrs.value as string
    // A text node can not be empty.
    const paragraph = innerSchema.node(
      'paragraph',
      null,
      value ? innerSchema.text(value) : []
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
    this.#node = node
    this.#updateValue.value = () => {
      if (!view.editable) return
      // The document may have changed since the tooltip was opened, so
      // the node is found again. A value for a node that is not selected
      // anymore is not written.
      const current = this.#target(view)
      if (!current || !this.#isSame(current.node, this.#node, true)) return
      const value = innerView.state.doc.textContent
      if (validate && !validate(value)) {
        this.#setInvalid(true)
        return
      }
      if (!(skipUnchanged && current.node.attrs.value === value)) {
        const { tr } = view.state
        tr.setNodeAttribute(current.pos, 'value', value)
        view.dispatch(tr)
      }
      requestAnimationFrame(() => {
        view.focus()
      })
    }
    return true
  }

  #shouldShow = (view: EditorView, prevState?: EditorState) => {
    const show = this.#open(view, prevState)
    if (!show) this.#onHide()
    return show
  }

  /// Opens the tooltip again for the selected node, after it was closed
  /// with `close`. It is false when the selection is not on a node that
  /// the tooltip edits.
  reopen = (view: EditorView) => {
    if (!this.#open(view, undefined, true)) return false
    const { from, to } = view.state.selection
    this.#provider.show(
      { getBoundingClientRect: () => posToDOMRect(view, from, to) },
      view
    )
    return true
  }

  /// Closes the tooltip without writing, and gives the focus back to the
  /// editor. The selection does not change. The tooltip does not open
  /// again by itself while the node stays selected.
  close = (view: EditorView) => {
    this.#dismissed = this.#target(view)?.node ?? null
    this.#provider.hide()
    this.#onHide()
    view.focus()
  }

  update = (view: EditorView, prevState?: EditorState) => {
    // The document and the selection are the same when the editor is
    // made read-only, so the provider does not see it.
    const { editable } = view
    if (editable !== this.#editable) {
      this.#editable = editable
      if (!editable) {
        this.#provider.hide()
        this.#onHide()
        return
      }
      if (!this.isOpen && this.#open(view)) {
        const { from, to } = view.state.selection
        this.#provider.show(
          { getBoundingClientRect: () => posToDOMRect(view, from, to) },
          view
        )
        return
      }
    }
    this.#provider.update(view, prevState)
  }

  destroy = () => {
    this.#onHide()
    this.#app.unmount()
    this.#provider.destroy()
    this.#content.remove()
  }
}
