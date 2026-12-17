import type { Ctx, Slice } from '@milkdown/ctx'
import type { Mark } from '@milkdown/prose/model'
import type { PluginView } from '@milkdown/prose/state'
import type { EditorView } from '@milkdown/prose/view'

import { commandsCtx, editorViewCtx } from '@milkdown/core'
import { TooltipProvider } from '@milkdown/plugin-tooltip'
import {
  linkSchema,
  sanitizeLinkHref,
  setLinkCommand,
} from '@milkdown/preset-commonmark'
import { posToDOMRect } from '@milkdown/prose'
import { TextSelection } from '@milkdown/prose/state'
import { createApp, ref, type App, type Ref } from 'vue'

import {
  linkTooltipConfig,
  linkTooltipState,
  type LinkTooltipConfig,
} from '../slices'
import { EditLink } from './component'

interface Data {
  from: number
  to: number
  mark: Mark | null
}

const defaultData: Data = {
  from: -1,
  to: -1,
  mark: null,
}

export class LinkEditTooltip implements PluginView {
  #content: HTMLElement
  #provider: TooltipProvider
  #data: Data = { ...defaultData }
  #app: App
  #config: Ref<LinkTooltipConfig>
  // Kept, because the context has no slice any more when an editor that
  // is destroyed destroys its views.
  #configSlice: Slice<LinkTooltipConfig>
  #src = ref('')

  constructor(
    readonly ctx: Ctx,
    view: EditorView
  ) {
    this.#config = ref(this.ctx.get(linkTooltipConfig.key))

    const content = document.createElement('div')
    content.className = 'milkdown-link-edit'

    const app = createApp(EditLink, {
      config: this.#config,
      src: this.#src,
      onConfirm: this.#confirmEdit,
      onCancel: this.#reset,
    })
    app.mount(content)
    this.#app = app

    this.#content = content
    this.#provider = new TooltipProvider({
      content,
      debounce: 0,
      shouldShow: () => false,
    })
    this.#provider.onHide = () => {
      requestAnimationFrame(() => {
        view.dom.focus({ preventScroll: true })
      })
    }
    this.#provider.update(view)
    this.#configSlice = ctx.use(linkTooltipConfig.key)
    this.#configSlice.on(this.#onConfigChange)
  }

  // An editor that is open takes the new config, for example its
  // placeholder when the language of the host changes.
  #onConfigChange = (config: LinkTooltipConfig) => {
    this.#config.value = config
  }

  #reset = () => {
    this.#stopOutsideClickListener()
    this.#provider.hide()
    this.ctx.update(linkTooltipState.key, (state) => ({
      ...state,
      mode: 'preview' as const,
    }))
    this.#data = { ...defaultData }
  }

  #onOutsidePointerDown = (e: PointerEvent) => {
    const target = e.target as Node | null
    if (!target) return
    if (this.#content.contains(target)) return
    this.#reset()
  }

  #startOutsideClickListener = () => {
    document.addEventListener('pointerdown', this.#onOutsidePointerDown, true)
  }

  #stopOutsideClickListener = () => {
    document.removeEventListener(
      'pointerdown',
      this.#onOutsidePointerDown,
      true
    )
  }

  #confirmEdit = (href: string) => {
    // `DOMPurify.sanitize` is for HTML markup and passes bare URL strings
    // through untouched; use a scheme allowlist to block `javascript:` etc.
    const link = sanitizeLinkHref(href)
    const { from, to, mark } = this.#data
    // An empty or unsafe target changes nothing.
    if (link && mark?.attrs.href !== link && this.#selectRange()) {
      const commands = this.ctx.get(commandsCtx)
      if (mark) {
        commands.call(setLinkCommand.key, { href: link })
      } else if (from !== to) {
        // A new link is a link of its own: it does not take the title of
        // a link that the range touches.
        commands.call(setLinkCommand.key, { href: link, title: null })
      } else {
        // The command changes the link that a caret is in or next to.
        // A new link at such a caret must not do that, so insert it here.
        const view = this.ctx.get(editorViewCtx)
        const type = linkSchema.type(this.ctx)
        view.dispatch(
          view.state.tr
            .insertText(link, from)
            .addMark(from, from + link.length, type.create({ href: link }))
            .scrollIntoView()
        )
      }
    }

    this.#reset()
  }

  // Make the selection the range that is edited, for the command to apply
  // to. `#enterEditMode` set it, and `update` leaves the edit mode when a
  // text selection moves away. A selection of another kind can still have
  // replaced it, for example a selection of the whole document.
  #selectRange = () => {
    const view = this.ctx.get(editorViewCtx)
    const { from, to } = this.#data
    if (from < 0 || to > view.state.doc.content.size) return false
    const selected = () => {
      const { selection } = view.state
      return (
        selection instanceof TextSelection &&
        selection.from === from &&
        selection.to === to
      )
    }
    if (selected()) return true

    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to))
    )
    // The host can refuse a transaction, or change it.
    return selected()
  }

  #enterEditMode = (value: string, from: number, to: number) => {
    const config = this.ctx.get(linkTooltipConfig.key)
    this.#config.value = config
    this.#src.value = value
    this.ctx.update(linkTooltipState.key, (state) => ({
      ...state,
      mode: 'edit' as const,
    }))
    const view = this.ctx.get(editorViewCtx)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to))
    )
    this.#provider.show(
      { getBoundingClientRect: () => posToDOMRect(view, from, to) },
      view
    )
    this.#startOutsideClickListener()
    requestAnimationFrame(() => {
      this.#content.querySelector('input')?.focus()
    })
  }

  update = (view: EditorView) => {
    const { state } = view
    const { selection } = state
    if (!(selection instanceof TextSelection)) return
    const { from, to } = selection
    if (from === this.#data.from && to === this.#data.to) return

    this.#reset()
  }

  destroy = () => {
    this.#configSlice.off(this.#onConfigChange)
    this.#stopOutsideClickListener()
    this.#app.unmount()
    this.#provider.destroy()
    this.#content.remove()
  }

  addLink = (from: number, to: number) => {
    this.#data = {
      from,
      to,
      mark: null,
    }
    this.#enterEditMode('', from, to)
  }

  editLink = (mark: Mark, from: number, to: number) => {
    this.#data = {
      from,
      to,
      mark,
    }
    this.#enterEditMode(mark.attrs.href, from, to)
  }

  removeLink = (from: number, to: number) => {
    const view = this.ctx.get(editorViewCtx)

    const tr = view.state.tr
    tr.removeMark(from, to, linkSchema.type(this.ctx))
    view.dispatch(tr)

    this.#reset()
  }
}
