import type { Ctx, Slice } from '@milkdown/ctx'
import type { Mark } from '@milkdown/prose/model'
import type { EditorState, PluginView } from '@milkdown/prose/state'
import type { EditorView } from '@milkdown/prose/view'

import { TooltipProvider } from '@milkdown/plugin-tooltip'
import { createApp, ref, type App, type Ref } from 'vue'

import type { LinkTooltipConfig, LinkToolTipState } from '../slices'

import { linkTooltipAPI, linkTooltipConfig, linkTooltipState } from '../slices'
import { PreviewLink } from './component'

export class LinkPreviewTooltip implements PluginView {
  #content: HTMLElement
  #provider: TooltipProvider
  #slice: Slice<LinkToolTipState>
  // Kept, because the context has no slice any more when an editor that
  // is destroyed destroys its views.
  #configSlice: Slice<LinkTooltipConfig>
  #config: Ref<LinkTooltipConfig>
  #src = ref('')
  #onEdit = ref(() => {})
  #onRemove = ref(() => {})
  #app: App
  #mounted = false
  #editorView: EditorView

  #hovering = false

  constructor(
    readonly ctx: Ctx,
    view: EditorView
  ) {
    this.#editorView = view
    this.#config = ref(this.ctx.get(linkTooltipConfig.key))
    this.#app = createApp(PreviewLink, {
      config: this.#config,
      src: this.#src,
      onEdit: this.#onEdit,
      onRemove: this.#onRemove,
    })
    this.#content = document.createElement('div')
    this.#content.className = 'milkdown-link-preview'

    this.#provider = new TooltipProvider({
      debounce: 0,
      content: this.#content,
      shouldShow: () => false,
    })
    this.#provider.update(view)
    this.#slice = ctx.use(linkTooltipState.key)
    this.#slice.on(this.#onStateChange)
    this.#configSlice = ctx.use(linkTooltipConfig.key)
    this.#configSlice.on(this.#onConfigChange)
  }

  // A preview that is open takes the new config, for example its labels
  // when the language of the host changes.
  #onConfigChange = (config: LinkTooltipConfig) => {
    this.#config.value = config
  }

  #onStateChange = ({ mode }: LinkToolTipState) => {
    if (mode === 'edit') this.#hide()
  }

  #onMouseEnter = () => {
    this.#hovering = true
  }

  #onMouseLeave = () => {
    this.#hovering = false
  }

  #hide = () => {
    // The listeners go away below, so no `mouseleave` would clear it.
    this.#hovering = false
    this.#provider.hide()
    this.#provider.element.removeEventListener('mouseenter', this.#onMouseEnter)
    this.#provider.element.removeEventListener('mouseleave', this.#onMouseLeave)
  }

  show = (mark: Mark, from: number, to: number, rect: DOMRect) => {
    this.#config.value = this.ctx.get(linkTooltipConfig.key)
    this.#src.value = mark.attrs.href
    this.#onEdit.value = () => {
      this.ctx.get(linkTooltipAPI.key).editLink(mark, from, to)
    }
    this.#onRemove.value = () => {
      this.ctx.get(linkTooltipAPI.key).removeLink(from, to)
      this.#hide()
    }

    // The preview is mounted when it is first shown, before it is placed.
    if (!this.#mounted) {
      this.#app.mount(this.#content)
      this.#mounted = true
    }
    this.#provider.show({ getBoundingClientRect: () => rect }, this.#editorView)
    this.#provider.element.addEventListener('mouseenter', this.#onMouseEnter)
    this.#provider.element.addEventListener('mouseleave', this.#onMouseLeave)
  }

  hide = () => {
    if (this.#hovering) return

    this.#hide()
  }

  // The actions hold the range of the link from when the preview was
  // shown. A change of the document can move the link, so the preview
  // goes away with it.
  update = (view: EditorView, prevState?: EditorState) => {
    if (prevState && !prevState.doc.eq(view.state.doc)) this.#hide()
  }

  destroy = () => {
    if (this.#mounted) this.#app.unmount()
    this.#slice.off(this.#onStateChange)
    this.#configSlice.off(this.#onConfigChange)
    this.#provider.destroy()
    this.#content.remove()
  }
}
