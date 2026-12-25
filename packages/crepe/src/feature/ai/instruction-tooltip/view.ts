import type { Ctx } from '@milkdown/kit/ctx'
import type { EditorState, PluginView } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

import { commandsCtx, editorViewCtx } from '@milkdown/kit/core'
import { TooltipProvider } from '@milkdown/kit/plugin/tooltip'
import { posToDOMRect } from '@milkdown/kit/prose'
import { TextSelection } from '@milkdown/kit/prose/state'
import { createApp, ref, shallowReactive, type App } from 'vue'

import type { ResolvedSuggestions } from './suggestions'

import { runAICmd } from '../commands'
import {
  AIInstructionInput,
  type AIInstructionTooltipChrome,
} from './component'

export interface AIInstructionTooltipViewConfig {
  placeholder: string
  chrome: AIInstructionTooltipChrome
  suggestions: ResolvedSuggestions
}

export class AIInstructionTooltipView implements PluginView {
  #content: HTMLElement
  #provider: TooltipProvider
  #app: App
  #placeholder
  #chrome: AIInstructionTooltipChrome
  #suggestions: ResolvedSuggestions
  #resetSignal
  #from = -1
  #to = -1
  /// The source of truth for whether the palette shows.
  /// `TooltipProvider.shouldShow` reads this flag. Every editor
  /// transition forwards `update()` to the provider, which keeps the
  /// floating position in sync with a layout change. The flag stops that
  /// forwarding from dismissing the palette.
  #wantsShow = false

  constructor(
    readonly ctx: Ctx,
    view: EditorView,
    config: AIInstructionTooltipViewConfig
  ) {
    // A ref re-renders the Vue component on a change. No setter exists
    // today, and the reactive form leaves room for a later API such as a
    // context-sensitive placeholder.
    this.#placeholder = ref(config.placeholder)
    // The component reads the chrome when it is rendered.
    this.#chrome = shallowReactive(config.chrome)
    this.#suggestions = shallowReactive(config.suggestions)
    // Each `show()` bumps this signal, which clears the input, the
    // submenu and the cursor state of the component. The Vue app stays
    // mounted across a hide and show cycle, so its local state would
    // otherwise reach the next session.
    this.#resetSignal = ref(0)

    const content = document.createElement('div')
    content.className = 'milkdown-ai-instruction'

    const app = createApp(AIInstructionInput, {
      placeholder: this.#placeholder,
      resetSignal: this.#resetSignal,
      suggestions: this.#suggestions,
      chrome: this.#chrome,
      onConfirm: this.#onConfirm,
      onCancel: this.#onCancel,
    })
    app.mount(content)
    this.#app = app
    this.#content = content

    this.#provider = new TooltipProvider({
      content,
      debounce: 0,
      offset: 10,
      shouldShow: () => this.#wantsShow,
      floatingUIOptions: {
        placement: 'bottom',
      },
    })
    this.#provider.onHide = () => {
      this.#wantsShow = false
      requestAnimationFrame(() => {
        try {
          // Only restore focus to the editor when the palette itself
          // was holding focus at hide time (Escape, Enter-to-confirm,
          // selection-driven dismissal). If the user dismissed the
          // palette by clicking somewhere else, focus is already on
          // that target and stealing it back would frustrate keyboard
          // and assistive-technology users trying to leave the editor.
          const root = this.#content.getRootNode() as Document | ShadowRoot
          const active = root.activeElement
          if (!active || !this.#content.contains(active)) return
          const v = this.ctx.get(editorViewCtx)
          v.dom.focus({ preventScroll: true })
        } catch {
          // Editor may be destroyed
        }
      })
    }
    this.#provider.update(view)
  }

  #onConfirm = (instruction: string, label?: string) => {
    if (!instruction.trim()) return
    // Dispatch first and only dismiss the palette on success. If
    // `runAICmd` rejects (no provider, an active streaming session, an
    // active diff review, …) the user's typed instruction stays visible
    // so they can retry once the editor is in a state that accepts it.
    const commands = this.ctx.get(commandsCtx)
    const accepted = commands.call(runAICmd.key, { instruction, label })
    if (!accepted) return
    this.#wantsShow = false
    this.#provider.hide()
  }

  #onCancel = () => {
    this.#wantsShow = false
    this.#provider.hide()
  }

  show = (from: number, to: number) => {
    // A read-only editor runs no AI action, so the palette does not open.
    if (!this.ctx.get(editorViewCtx).editable) return
    this.#from = from
    this.#to = to
    this.#resetSignal.value++
    this.#wantsShow = true
    const view = this.ctx.get(editorViewCtx)
    this.#provider.show(
      { getBoundingClientRect: () => posToDOMRect(view, from, to) },
      view
    )
    requestAnimationFrame(() => {
      this.#content.querySelector('input')?.focus()
    })
  }

  update = (view: EditorView, prevState?: EditorState) => {
    const { selection } = view.state
    // Hide whenever the anchor selection moves OR becomes a non-text
    // selection (e.g. user clicks an image or table node). Otherwise the
    // tooltip would stay orphaned on screen with no valid range.
    const isTextSelection = selection instanceof TextSelection
    const movedRange =
      selection.from !== this.#from || selection.to !== this.#to
    // The palette also closes when the editor becomes read-only.
    if (!isTextSelection || movedRange || !view.editable) {
      this.#wantsShow = false
      this.#provider.hide()
      return
    }

    // Forward to the provider so floating UI re-runs its position
    // calculation against the current view (anchor coordinates can shift
    // with layout/document changes even when from/to stay the same).
    this.#provider.update(view, prevState)
  }

  /// Set the texts of the palette again, when the locale changes.
  setTexts = (texts: AIInstructionTooltipViewConfig) => {
    this.#placeholder.value = texts.placeholder
    Object.assign(this.#chrome, texts.chrome)
    Object.assign(this.#suggestions, texts.suggestions)
  }

  destroy = () => {
    this.#app.unmount()
    this.#provider.destroy()
    this.#content.remove()
  }
}
