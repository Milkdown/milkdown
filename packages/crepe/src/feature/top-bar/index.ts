import type { Ctx } from '@milkdown/kit/ctx'
import type { EditorState, PluginView } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

import { EditorViewReady } from '@milkdown/kit/core'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { $ctx, $prose } from '@milkdown/kit/utils'
import { createApp, ref, type App, type Ref } from 'vue'

import type { GroupBuilder } from '../../utils'
import type { DefineFeature } from '../shared'
import type { HeadingOption, TopBarItem } from './config'

import { crepeFeatureConfig, onCrepeLocale } from '../../core/slice'
import { CrepeFeature } from '../../feature'
import { withMeta } from '../../utils'
import { TopBar } from './component'

interface TopBarConfig {
  headingOptions: HeadingOption[]
  boldIcon: string
  italicIcon: string
  strikethroughIcon: string
  codeIcon: string
  linkIcon: string
  imageIcon: string
  tableIcon: string
  footnoteIcon: string
  codeBlockIcon: string
  mathIcon: string
  diagramIcon: string
  quoteIcon: string
  hrIcon: string
  bulletListIcon: string
  orderedListIcon: string
  taskListIcon: string
  chevronDownIcon: string
  /// Accessible names for the built-in items, for localization. Each
  /// name defaults to its English label.
  boldLabel: string
  italicLabel: string
  strikethroughLabel: string
  codeLabel: string
  bulletListLabel: string
  orderedListLabel: string
  taskListLabel: string
  linkLabel: string
  imageLabel: string
  tableLabel: string
  footnoteLabel: string
  codeBlockLabel: string
  mathLabel: string
  diagramLabel: string
  quoteLabel: string
  hrLabel: string
  buildTopBar: (builder: GroupBuilder<TopBarItem>) => void
}

export type TopBarFeatureConfig = Partial<TopBarConfig>

const topBarPluginKey = new PluginKey('CREPE_TOP_BAR')

class TopBarView implements PluginView {
  #container: HTMLElement
  #app: App
  #version: Ref<number>
  #viewReady = ref(false)
  #destroyed = false
  #offLocale: () => void

  constructor(ctx: Ctx, view: EditorView, config?: TopBarFeatureConfig) {
    this.#version = ref(0)

    const container = document.createElement('div')
    container.className = 'milkdown-top-bar'

    const mount = () => {
      const app = createApp(TopBar, {
        ctx,
        config,
        version: this.#version,
        viewReady: this.#viewReady,
      })
      app.mount(container)
      return app
    }
    this.#container = container
    this.#app = mount()
    // The items are worded when the top bar is mounted.
    this.#offLocale = onCrepeLocale(ctx, () => {
      this.#app.unmount()
      this.#app = mount()
    })

    // The view is made before the editor is created, and the items are
    // checked only once the view can be read from the ctx. Render again
    // then, so the first state of the items is right without waiting for
    // the first update.
    ctx
      .wait(EditorViewReady)
      .then(() => {
        if (this.#destroyed) return
        this.#viewReady.value = true
      })
      .catch(() => {})

    // Insert the top bar before the editor content
    const editorRoot = view.dom.parentElement
    if (editorRoot) {
      editorRoot.insertBefore(container, editorRoot.firstChild)
    }

    this.update(view)
  }

  update = (view: EditorView, _prevState?: EditorState) => {
    this.#container.style.display = view.editable ? '' : 'none'
    this.#version.value++
  }

  destroy = () => {
    this.#destroyed = true
    this.#offLocale()
    this.#app.unmount()
    this.#container.remove()
  }
}

interface TopBarPluginConfig {
  view: (view: EditorView) => PluginView
}

const topBarSlice = $ctx(
  {
    view: () => ({
      update: () => {},
      destroy: () => {},
    }),
  } as TopBarPluginConfig,
  'topBarConfig'
)

withMeta(topBarSlice, {
  displayName: 'Ctx<topBarConfig>',
  group: 'TopBar',
})

const topBarPlugin = $prose((ctx) => {
  const config = ctx.get(topBarSlice.key)
  return new Plugin({
    key: topBarPluginKey,
    view: config.view,
  })
})

withMeta(topBarPlugin, {
  displayName: 'Prose<topBar>',
  group: 'TopBar',
})

export const topBar: DefineFeature<TopBarFeatureConfig> = (editor, config) => {
  editor
    .config(crepeFeatureConfig(CrepeFeature.TopBar))
    .config((ctx) => {
      ctx.set(topBarSlice.key, {
        view: (view) => new TopBarView(ctx, view, config),
      })
    })
    .use(topBarSlice)
    .use(topBarPlugin)
}
