import type { Ctx } from '@milkdown/kit/ctx'
import type { PluginView } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

import { editorViewCtx } from '@milkdown/kit/core'
import {
  BlockProvider,
  block,
  blockConfig,
  type BlockProviderOptions,
} from '@milkdown/kit/plugin/block'
import { paragraphSchema } from '@milkdown/kit/preset/commonmark'
import { findParent } from '@milkdown/kit/prose'
import { TextSelection } from '@milkdown/kit/prose/state'
import { createApp, type App } from 'vue'

import type { BlockEditFeatureConfig } from '../index'

import { onCrepeLocale, useCrepeLocale } from '../../../core/slice'
import { menuIcon, plusIcon } from '../../../icons'
import { mathInlineId } from '../../latex/constants'
import { menuAPI } from '../menu'
import { BlockHandle } from './component'

class BlockHandleView implements PluginView {
  #content: HTMLElement
  #provider: BlockProvider
  #app: App | null = null
  readonly #offLocale: () => void
  readonly #ctx: Ctx
  readonly #view: EditorView
  readonly #config?: BlockEditFeatureConfig

  constructor(ctx: Ctx, view: EditorView, config?: BlockEditFeatureConfig) {
    this.#ctx = ctx
    this.#view = view
    this.#config = config
    const content = document.createElement('div')
    content.classList.add('milkdown-block-handle')
    this.#content = content
    const blockProviderOptions = (config?.blockHandle ??
      {}) as Partial<BlockProviderOptions>
    this.#provider = new BlockProvider({
      ctx,
      content,
      getOffset: blockProviderOptions.getOffset ?? (() => 16),
      getPlacement:
        blockProviderOptions.getPlacement ??
        (({ active, blockDom }) => {
          if (active.node.type.name === 'heading') return 'left'

          let totalDescendant = 0
          active.node.descendants((node) => {
            totalDescendant += node.childCount
          })
          const dom = active.el
          const domRect = dom.getBoundingClientRect()
          const handleRect = blockDom.getBoundingClientRect()
          const style = window.getComputedStyle(dom)
          const paddingTop = Number.parseInt(style.paddingTop, 10) || 0
          const paddingBottom = Number.parseInt(style.paddingBottom, 10) || 0
          const height = domRect.height - paddingTop - paddingBottom
          const handleHeight = handleRect.height
          return totalDescendant > 2 || handleHeight < height
            ? 'left-start'
            : 'left'
        }),
      shouldShow: blockProviderOptions.shouldShow,
      getPosition: blockProviderOptions.getPosition,
      middleware: blockProviderOptions.middleware,
      floatingUIOptions: blockProviderOptions.floatingUIOptions,
      root: blockProviderOptions.root,
    })
    // The handle is mounted when it is first shown. The provider places it
    // right after, so it measures the handle with its content.
    const show = this.#provider.show
    this.#provider.show = (active) => {
      this.#mount()
      this.#syncReadonly()
      show(active)
    }
    // The add button is named when the handle is mounted.
    this.#offLocale = onCrepeLocale(ctx, () => {
      if (!this.#app) return
      this.#app.unmount()
      this.#app = null
      this.#mount()
    })
    this.update()
  }

  #mount = () => {
    if (this.#app) return
    const config = this.#config
    const app = createApp(BlockHandle, {
      onAdd: this.onAdd,
      addIcon: config?.handleAddIcon ?? plusIcon,
      addLabel:
        config?.handleAddLabel ?? useCrepeLocale(this.#ctx)['blockHandle.add'],
      handleIcon: config?.handleDragIcon ?? menuIcon,
    })
    app.mount(this.#content)
    this.#app = app
  }

  // The style sheet hides the add button of a read-only editor.
  #syncReadonly = () => {
    this.#content.dataset.readonly = String(!this.#view.editable)
  }

  update = () => {
    this.#syncReadonly()
    this.#provider.update()
  }

  destroy = () => {
    this.#offLocale()
    this.#provider.destroy()
    this.#content.remove()
    this.#app?.unmount()
  }

  onAdd = () => {
    const ctx = this.#ctx
    const view = ctx.get(editorViewCtx)
    if (!view.editable) return
    if (!view.hasFocus()) view.focus()

    const { state, dispatch } = view
    const active = this.#provider.active
    if (!active) return

    const $pos = active.$pos
    const pos = $pos.pos + active.node.nodeSize
    let tr = state.tr.insert(pos, paragraphSchema.type(ctx).create())
    tr = tr.setSelection(TextSelection.near(tr.doc.resolve(pos)))
    dispatch(tr.scrollIntoView())

    this.#provider.hide()
    ctx.get(menuAPI.key).show(tr.selection.from)
  }
}

export function configureBlockHandle(
  ctx: Ctx,
  config?: BlockEditFeatureConfig
) {
  ctx.set(blockConfig.key, {
    filterNodes: (pos, node) => {
      // An inline formula is an atom: it is the node under the pointer, and
      // never a parent of the position. The handle belongs to its block.
      if (node.type.name === mathInlineId) return false
      // The frontmatter can not move: it has to be the first child of the
      // document, and a drop elsewhere makes it a code block. It gets no
      // handle, and no button that adds a block after it.
      if (node.type.name === 'frontmatter') return false

      const filter = findParent((node) =>
        ['table', 'blockquote'].includes(node.type.name)
      )(pos)
      if (filter) return false

      return true
    },
    showInReadonly: config?.handleInReadonly ?? false,
  })
  ctx.set(block.key, {
    view: (view) => new BlockHandleView(ctx, view, config),
  })
}
