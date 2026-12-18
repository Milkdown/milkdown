import type { Ctx } from '@milkdown/kit/ctx'
import type { EditorView } from '@milkdown/kit/prose/view'

import { shift } from '@floating-ui/dom'
import {
  SlashProvider,
  slashFactory,
  type SlashProviderOptions,
} from '@milkdown/kit/plugin/slash'
import {
  TextSelection,
  type PluginView,
  type Selection,
} from '@milkdown/kit/prose/state'
import { $ctx } from '@milkdown/kit/utils'
import { createApp, ref, watch, type App, type Ref } from 'vue'

import type { BlockEditFeatureConfig } from '../index'

import { onCrepeLocale } from '../../../core/slice'
import { isInCodeBlock, isInList, withMeta } from '../../../utils'
import { Menu } from './component'
import { getGroups } from './config'

export const menu = slashFactory('CREPE_MENU')

withMeta(menu[0], {
  displayName: 'Ctx<menuSpec>',
  group: 'BlockEdit',
})

withMeta(menu[1], {
  displayName: 'Prose<menu>',
  group: 'BlockEdit',
})

interface MenuAPI {
  show: (pos: number) => void
  hide: () => void
}

export const menuAPI = $ctx(
  {
    show: () => {},
    hide: () => {},
  } as MenuAPI,
  'menuAPICtx'
)

withMeta(menuAPI, {
  displayName: 'Ctx<menuAPI>',
  group: 'BlockEdit',
})

export function configureMenu(ctx: Ctx, config?: BlockEditFeatureConfig) {
  ctx.set(menu.key, {
    view: (view) => new MenuView(ctx, view, config),
  })
}

class MenuView implements PluginView {
  readonly #content: HTMLElement
  readonly #dispose: () => void
  readonly #mount: () => void
  readonly #filter: Ref<string>
  readonly #slashProvider: SlashProvider
  #programmaticallyPos: number | null = null
  #hidden = false

  constructor(ctx: Ctx, view: EditorView, config?: BlockEditFeatureConfig) {
    const content = document.createElement('div')
    content.classList.add('milkdown-slash-menu')
    const show = ref(false)

    const filter = ref('')
    this.#filter = filter

    const hide = this.hide

    this.#content = content
    // oxlint-disable-next-line ts/no-this-alias
    const self = this
    const slashMenuOptions = (config?.slashMenu ??
      {}) as Partial<SlashProviderOptions>
    this.#slashProvider = new SlashProvider({
      content: this.#content,
      debounce: 20,
      shouldShow(this: SlashProvider, view: EditorView) {
        if (isInCodeBlock(view.state.selection)) return false

        const pos = self.#programmaticallyPos

        // A typed slash opens no menu in a list item. The add button opens
        // it there too: the block it adds can land in a list item.
        if (typeof pos !== 'number' && isInList(view.state.selection))
          return false

        const currentText = this.getContent(view, (node) =>
          ['paragraph', 'heading'].includes(node.type.name)
        )

        if (currentText == null) return false

        if (!isSelectionAtEndOfNode(view.state.selection)) {
          return false
        }

        if (typeof pos === 'number') {
          const maxSize = view.state.doc.nodeSize - 2
          const validPos = Math.min(pos, maxSize)
          if (
            view.state.doc.resolve(validPos).node() !==
            view.state.doc.resolve(view.state.selection.from).node()
          ) {
            self.#programmaticallyPos = null

            return false
          }
        } else if (!currentText.startsWith('/')) return false

        // Only now is the text a filter. A renderer of the host gets it at
        // once, and can close the menu for it. Then the menu stays closed.
        self.#hidden = false
        filter.value = currentText.startsWith('/')
          ? currentText.slice(1)
          : currentText
        if (self.#hidden) return false
        // The provider places the menu right after, so it measures the menu
        // with its items.
        self.#mount()
        return true
      },
      offset: slashMenuOptions.offset ?? 10,
      // The menu starts at the caret. Near the right edge it moves left to
      // stay on the screen.
      middleware: [
        shift({ padding: 8 }),
        ...(slashMenuOptions.middleware ?? []),
      ],
      floatingUIOptions: slashMenuOptions.floatingUIOptions,
      root: slashMenuOptions.root,
    })

    this.#slashProvider.onShow = () => {
      show.value = true
    }
    this.#slashProvider.onHide = () => {
      show.value = false
    }
    if (config?.renderMenu) {
      // The host renders the menu. It gets every state that the menu of
      // Crepe would render.
      let live = true
      const renderer = config.renderMenu({
        ctx,
        container: content,
        hide,
        run: (item) => {
          // The host can call it late, when the editor is gone.
          if (!live) return
          item.onRun?.(ctx)
          hide()
        },
      })
      let shown: boolean | null = null
      const emit = () => {
        // While the menu is closed, the filter is the text of the block
        // around the caret. That is nothing to render.
        if (!show.value && shown === false) return
        const text = show.value ? filter.value : ''
        const { groups, size } = getGroups(text, config, ctx)
        // Nothing matches the filter: close the menu, as the menu of Crepe
        // does. Closing sets `show`, which emits the closed state.
        if (show.value && size === 0) return hide()
        shown = show.value
        renderer.update({ show: shown, filter: text, groups, size })
      }
      const stop = watch([show, filter], emit, { flush: 'sync' })
      emit()
      // An open menu gets its items again, worded by the new locale.
      const offLocale = onCrepeLocale(ctx, emit)
      this.#mount = () => {}
      this.#dispose = () => {
        live = false
        offLocale()
        stop()
        renderer.destroy()
      }
    } else {
      // The menu of Crepe is mounted when it is first shown.
      let app: App | null = null
      this.#mount = () => {
        if (app) return
        app = createApp(Menu, {
          ctx,
          config,
          show,
          filter,
          hide,
        })
        app.mount(content)
      }
      // The items are worded when the menu is mounted.
      const offLocale = onCrepeLocale(ctx, () => {
        if (!app) return
        app.unmount()
        app = null
        if (show.value) this.#mount()
      })
      this.#dispose = () => {
        offLocale()
        app?.unmount()
      }
    }

    this.update(view)

    ctx.set(menuAPI.key, {
      show: (pos) => this.show(pos),
      hide: () => this.hide(),
    })
  }

  update = (view: EditorView) => {
    this.#slashProvider.update(view)
  }

  show = (pos: number) => {
    this.#programmaticallyPos = pos
    this.#filter.value = ''
    this.#mount()
    this.#slashProvider.show()
  }

  hide = () => {
    this.#hidden = true
    this.#programmaticallyPos = null
    this.#slashProvider.hide()
  }

  destroy = () => {
    this.#slashProvider.destroy()
    try {
      this.#dispose()
    } finally {
      // Also when the renderer of the host throws.
      this.#content.remove()
    }
  }
}

function isSelectionAtEndOfNode(selection: Selection) {
  if (!(selection instanceof TextSelection)) return false

  const { $head } = selection
  const parent = $head.parent
  const offset = $head.parentOffset

  return offset === parent.content.size
}
