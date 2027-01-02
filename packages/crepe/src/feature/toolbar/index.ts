import type { Ctx } from '@milkdown/kit/ctx'
import type {
  EditorState,
  PluginView,
  Selection,
} from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

import { TooltipProvider, tooltipFactory } from '@milkdown/kit/plugin/tooltip'
import { TextSelection } from '@milkdown/kit/prose/state'
import { createApp, ref, shallowRef, type App, type ShallowRef } from 'vue'

import type { GroupBuilder } from '../../utils'
import type { DefineFeature } from '../shared'

import { crepeFeatureConfig, onCrepeLocale } from '../../core/slice'
import { CrepeFeature } from '../../feature'
import { isInFrontmatter, withMeta } from '../../utils'
import { Toolbar } from './component'
import { getGroups, type ToolbarItem } from './config'

export { keymapRef } from '../../utils/keyboard-shortcut'
export type { KeymapRef } from '../../utils/keyboard-shortcut'
export type { ToolbarItem } from './config'

interface ToolbarConfig {
  boldIcon: string
  codeIcon: string
  italicIcon: string
  linkIcon: string
  strikethroughIcon: string
  latexIcon: string
  footnoteIcon: string
  aiIcon: string
  commentIcon: string
  /// Accessible names for the built-in items, for localization. Each
  /// name defaults to its English label.
  boldLabel: string
  codeLabel: string
  italicLabel: string
  linkLabel: string
  strikethroughLabel: string
  latexLabel: string
  footnoteLabel: string
  aiLabel: string
  commentLabel: string
  buildToolbar: (builder: GroupBuilder<ToolbarItem>) => void
}

export type ToolbarFeatureConfig = Partial<ToolbarConfig>

const toolbarTooltip = tooltipFactory('CREPE_TOOLBAR')

withMeta(toolbarTooltip[0], {
  displayName: 'Ctx<toolbarTooltipSpec>',
  group: 'Toolbar',
})

withMeta(toolbarTooltip[1], {
  target: 'toolbarTooltip',
  group: 'Toolbar',
})

class ToolbarView implements PluginView {
  #tooltipProvider: TooltipProvider
  #content: HTMLElement
  #app: App | null = null
  #selection: ShallowRef<Selection>
  #show = ref(false)
  #offLocale: () => void

  constructor(ctx: Ctx, view: EditorView, config?: ToolbarFeatureConfig) {
    const content = document.createElement('div')
    content.className = 'milkdown-toolbar'
    this.#selection = shallowRef(view.state.selection)
    this.#content = content

    // The toolbar is mounted when it is first shown. The provider places
    // it right after, so it measures the toolbar with its items.
    const mount = () => {
      if (this.#app) return
      const app = createApp(Toolbar, {
        ctx,
        hide: this.hide,
        config,
        selection: this.#selection,
        show: this.#show,
      })
      app.mount(content)
      this.#app = app
    }

    this.#tooltipProvider = new TooltipProvider({
      content: this.#content,
      debounce: 20,
      offset: 10,
      shouldShow(view: EditorView) {
        const { doc, selection } = view.state
        const { empty, from, to } = selection

        const isEmptyTextBlock =
          !doc.textBetween(from, to).length &&
          selection instanceof TextSelection

        const isNotTextBlock = !(selection instanceof TextSelection)

        const activeElement = (view.dom.getRootNode() as ShadowRoot | Document)
          .activeElement
        const isTooltipChildren = content.contains(activeElement)

        const notHasFocus = !view.hasFocus() && !isTooltipChildren

        const isReadonly = !view.editable

        // The frontmatter takes no mark.
        if (
          notHasFocus ||
          isNotTextBlock ||
          isInFrontmatter(selection) ||
          empty ||
          isEmptyTextBlock ||
          isReadonly
        )
          return false

        // With every format of the items excluded, there is no item.
        if (getGroups(config, ctx).length === 0) return false

        mount()
        return true
      },
    })
    this.#tooltipProvider.onShow = () => {
      this.#show.value = true
    }
    this.#tooltipProvider.onHide = () => {
      this.#show.value = false
    }
    // The items are worded when the toolbar is mounted.
    this.#offLocale = onCrepeLocale(ctx, () => {
      if (!this.#app) return
      this.#app.unmount()
      this.#app = null
      if (this.#show.value) mount()
    })
    this.update(view)
  }

  update = (view: EditorView, prevState?: EditorState) => {
    this.#tooltipProvider.update(view, prevState)
    this.#selection.value = view.state.selection
  }

  destroy = () => {
    this.#offLocale()
    this.#tooltipProvider.destroy()
    this.#app?.unmount()
    this.#content.remove()
  }

  hide = () => {
    this.#tooltipProvider.hide()
  }
}

export const toolbar: DefineFeature<ToolbarFeatureConfig> = (
  editor,
  config
) => {
  editor
    .config(crepeFeatureConfig(CrepeFeature.Toolbar))
    .config((ctx) => {
      ctx.set(toolbarTooltip.key, {
        view: (view) => new ToolbarView(ctx, view, config),
      })
    })
    .use(toolbarTooltip)
}
