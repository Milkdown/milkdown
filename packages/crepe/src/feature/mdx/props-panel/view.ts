import type { Ctx } from '@milkdown/kit/ctx'
import type { PluginKey, PluginView } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

import { commandsCtx, editorHistoryCtx } from '@milkdown/kit/core'
import {
  attributesToProps,
  mdxComponentsConfig,
  mergeProps,
  updateMdxJsxAttributesCommand,
  type MdxJsxAttributeNode,
  type MdxPropValue,
} from '@milkdown/kit/plugin/mdx'
import { TooltipProvider } from '@milkdown/kit/plugin/tooltip'
import {
  createApp,
  shallowReactive,
  shallowRef,
  type App,
  type ShallowRef,
} from 'vue'

import type { FieldCommit, FieldInput, PropField } from './fields'
import type { TargetState, PropsTarget } from './target'

import { onCrepeLocale } from '../../../core/slice'
import { isValidMdxExpression } from '../expression'
import { PropsPanel, type MdxPropsPanelConfig } from './component'
import { commitField, readFields } from './fields'
import { fitsPlace } from './place'
import { isInTable, isSingleLine, targetAt } from './target'

/// What the component shows.
export interface PanelState {
  /// Changes when the panel is for another element.
  serial: number
  label: string
  open: boolean
  fields: PropField[]
}

const propsOf = (target: PropsTarget) =>
  attributesToProps(target.node.attrs.attributes as MdxJsxAttributeNode[]).props

/// The panel for the props of the JSX element that the selection is on.
export class MdxPropsPanelView implements PluginView {
  readonly #ctx: Ctx
  readonly #view: EditorView
  readonly #key: PluginKey<TargetState>
  readonly #content: HTMLElement
  readonly #provider: TooltipProvider
  readonly #app: App
  readonly #state: ShallowRef<PanelState | null> = shallowRef(null)
  #serial = -1
  #open = false
  #frame = 0
  // A press on the panel that has not ended in a click yet.
  #pressed = false
  #destroyed = false
  readonly #offLocale: () => void

  constructor(
    ctx: Ctx,
    view: EditorView,
    key: PluginKey<TargetState>,
    getConfig: () => MdxPropsPanelConfig
  ) {
    this.#ctx = ctx
    this.#view = view
    this.#key = key

    const content = document.createElement('div')
    content.className = 'milkdown-mdx-props-panel'
    this.#content = content
    // The panel reads the config when it is rendered, so it is rendered
    // again when the locale gives other texts.
    const config = shallowReactive(getConfig())
    this.#offLocale = onCrepeLocale(ctx, () => {
      Object.assign(config, getConfig())
    })
    this.#app = createApp(PropsPanel, {
      config,
      state: this.#state,
      hasFocus: this.#hasFocus,
      onToggle: this.#toggle,
      onCommit: this.#commit,
      onClose: this.#closeAndFocus,
    })
    this.#app.mount(content)

    // The panel is placed by hand, next to the element and not at the
    // selection, so the provider never decides to show it.
    this.#provider = new TooltipProvider({
      content,
      debounce: 0,
      offset: 4,
      shouldShow: () => false,
      floatingUIOptions: { placement: 'top-end' },
    })
    this.#provider.update(view)

    view.dom.addEventListener('focus', this.#onFocusChange)
    view.dom.addEventListener('blur', this.#onFocusChange)
    content.addEventListener('focusout', this.#onFocusChange)
    content.addEventListener('click', this.#onClick)
    content.ownerDocument.addEventListener('pointerdown', this.#onPress, true)
    content.ownerDocument.addEventListener(
      'pointercancel',
      this.#onPressCancel,
      true
    )

    this.#render()
  }

  /// Whether the focus is in the panel. In a shadow root the document
  /// has the host as its active element, so the root of the panel is
  /// asked.
  #hasFocus = () => {
    const root = this.#content.getRootNode() as Document | ShadowRoot
    return this.#content.contains(root.activeElement)
  }

  #target(): PropsTarget | null {
    const view = this.#view
    if (!view.editable) return null
    const { pos } = this.#key.getState(view.state) ?? {}
    if (pos == null) return null
    const config = this.#ctx.get(mdxComponentsConfig.key)
    return targetAt(pos, view.state.doc.nodeAt(pos), config)
  }

  #render = () => {
    const view = this.#view
    const target = this.#target()
    // A panel that shows is hidden by `#onFocusChange` when the focus
    // leaves. While the focus moves from one field to the next, no
    // element has it, and a change written on blur must not hide the
    // panel then.
    const focused =
      this.#state.value != null || view.hasFocus() || this.#hasFocus()
    if (!target || !focused) {
      this.#hide()
      return
    }

    const { serial } = this.#key.getState(view.state)!
    // Every element starts with the form closed.
    if (serial !== this.#serial) this.#open = false
    this.#serial = serial

    this.#state.value = {
      serial,
      label: target.spec.label ?? target.name,
      open: this.#open,
      fields: readFields(target.spec, propsOf(target)),
    }

    const { pos } = target
    // The view of the element may be made again, so the element is found
    // by its position each time.
    this.#provider.show(
      {
        getBoundingClientRect: () => {
          const dom = view.nodeDOM(pos)
          return dom instanceof HTMLElement
            ? dom.getBoundingClientRect()
            : new DOMRect()
        },
      },
      view
    )
  }

  #hide() {
    const hadFocus = this.#hasFocus()
    this.#open = false
    this.#serial = -1
    this.#state.value = null
    this.#provider.hide()
    // The element is gone while the focus was in the form.
    if (hadFocus) this.#view.focus()
  }

  // The panel shows while the editor or the panel has the focus. The
  // focus moves from one to the other in two events, so it is read once
  // both are done.
  #onFocusChange = () => {
    cancelAnimationFrame(this.#frame)
    this.#frame = requestAnimationFrame(() => {
      const shown = this.#state.value != null
      const focused = this.#pressed || this.#view.hasFocus() || this.#hasFocus()
      if (shown && !focused) this.#hide()
      else if (!shown && focused) this.#render()
    })
  }

  // A touch on the panel can take the focus from the editor before the
  // click comes, and Safari gives the focus to no button. The panel must
  // not hide between the press and the click.
  #onPress = (event: PointerEvent) => {
    const pressed = event.composedPath().includes(this.#content)
    if (this.#pressed && !pressed) this.#onFocusChange()
    this.#pressed = pressed
  }

  // A press that becomes a scroll ends with no click.
  #onPressCancel = () => {
    if (!this.#pressed) return
    this.#pressed = false
    this.#onFocusChange()
  }

  // After a click on the panel that left the focus nowhere, the button
  // takes it, so the panel stays until the focus goes somewhere else.
  #onClick = () => {
    this.#pressed = false
    if (!this.#state.value || this.#view.hasFocus() || this.#hasFocus()) return
    this.#content
      .querySelector<HTMLElement>('.mdx-props-edit')
      ?.focus({ preventScroll: true })
  }

  #toggle = () => {
    if (!this.#state.value) return
    this.#open = !this.#open
    this.#render()
  }

  /// Whether the form is open.
  get open() {
    return this.#state.value?.open ?? false
  }

  /// Close the form, and give the focus back to the editor when it was in
  /// the panel.
  close = () => {
    if (!this.#open) return
    const hadFocus = this.#hasFocus()
    this.#open = false
    this.#render()
    if (hadFocus) this.#view.focus()
  }

  #closeAndFocus = () => {
    this.#open = false
    this.#render()
    this.#view.focus()
  }

  #commit = (
    serial: number,
    name: string,
    base: string,
    input: FieldInput
  ): FieldCommit => {
    const view = this.#view
    // A new state of the editor makes a new panel, and that one counts
    // the elements from the start again. A field of the old panel
    // writes nothing.
    if (this.#destroyed) return { kind: 'skip' }
    // A field of a form that is gone, for an element that is not the
    // one of the panel now, writes nothing.
    if (serial !== this.#key.getState(view.state)?.serial)
      return { kind: 'skip' }
    // The document may have changed since the form was drawn, so the
    // element and its value are read again.
    const { state } = view
    const target = this.#target()
    if (!target || !Object.hasOwn(target.props, name)) return { kind: 'skip' }
    const props = propsOf(target)
    const current = Object.hasOwn(props, name) ? props[name] : undefined
    const field = readFields(target.spec, props).find(
      (field) => field.name === name
    )!
    // The value changed after the field was drawn, and the field has not
    // shown the new one yet. What was typed was for the old value.
    if (field.current !== base) return { kind: 'skip' }

    const result = commitField(field, input, current, (source) =>
      isValidMdxExpression(this.#ctx, source, 'attribute')
    )
    // The checks run the parser, and the parser calls `formatMessage`
    // of the host. If that changed the document, the element may not be
    // where it was when it was read.
    if (view.state !== state) return { kind: 'skip' }
    if (result.kind !== 'write') return result
    const fits = this.#fits(target, name, result.value)
    if (view.state !== state) return { kind: 'skip' }
    if (!fits) return { kind: 'invalid', reason: 'place' }

    const command = this.#ctx
      .get(commandsCtx)
      .get(updateMdxJsxAttributesCommand.key)
    // Each change is a step of its own in the history, apart from what
    // was typed before it and what is typed after it.
    const history = this.#ctx.get(editorHistoryCtx)
    command({ pos: target.pos, props: { [name]: result.value } })(
      view.state,
      (tr) => view.dispatch(history?.closeGroup(tr) ?? tr)
    )
    if (history) view.dispatch(history.closeGroup(view.state.tr))
    return result
  }

  // Whether the element can have the new value where it is in the
  // document.
  #fits(target: PropsTarget, name: string, value: MdxPropValue | null) {
    const { state } = this.#view
    const attributes = mergeProps(
      target.node.attrs.attributes as MdxJsxAttributeNode[],
      { [name]: value }
    )
    const fits = fitsPlace(this.#ctx, state, target.pos, attributes)
    if (fits != null) return fits

    // The block of the element does not tell. What is known of the
    // places is used.
    // A `br` with no attributes is read as an empty line.
    if (target.name === 'br' && attributes.length === 0) return false
    if (value == null || value === true) return true
    const text = typeof value === 'string' ? value : value.expression
    // A `|` ends the cell of a table.
    if (text.includes('|') && isInTable(state, target.pos)) return false
    // A line of text takes less than a block does, and a heading and a
    // line of a table have one line.
    if (!target.node.isInline) return true
    if (text.includes('\n') && isSingleLine(state, target.pos)) return false
    return typeof value === 'string'
      ? !/\n[ \t]*\n/.test(text)
      : isValidMdxExpression(this.#ctx, text, 'inline-attribute')
  }

  update = () => {
    this.#render()
  }

  destroy = () => {
    this.#destroyed = true
    this.#offLocale()
    cancelAnimationFrame(this.#frame)
    this.#view.dom.removeEventListener('focus', this.#onFocusChange)
    this.#view.dom.removeEventListener('blur', this.#onFocusChange)
    this.#content.removeEventListener('focusout', this.#onFocusChange)
    this.#content.removeEventListener('click', this.#onClick)
    this.#content.ownerDocument.removeEventListener(
      'pointerdown',
      this.#onPress,
      true
    )
    this.#content.ownerDocument.removeEventListener(
      'pointercancel',
      this.#onPressCancel,
      true
    )
    this.#app.unmount()
    this.#provider.destroy()
    this.#content.remove()
  }
}
