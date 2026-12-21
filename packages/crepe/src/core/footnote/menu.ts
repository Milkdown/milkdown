import type { Ctx } from '@milkdown/kit/ctx'
import type { EditorView } from '@milkdown/kit/prose/view'

import { TooltipProvider } from '@milkdown/kit/plugin/tooltip'
import { footnoteKey } from '@milkdown/kit/preset/gfm'
import { posToDOMRect } from '@milkdown/kit/prose'
import {
  type EditorState,
  Plugin,
  PluginKey,
  type PluginView,
} from '@milkdown/kit/prose/state'
import { $prose } from '@milkdown/kit/utils'

import { withMeta } from '../../utils'
import { useCrepeLocale } from '../slice'
import { definitionsOf, referenceName } from './shared'

/// The state of the plugin: the start of the typed reference whose menu
/// was closed with Escape. The menu does not open again for it. The
/// position follows the changes of the document.
const menuKey = new PluginKey<number | null>('CREPE_FOOTNOTE_MENU')

/// The start of a reference that is typed: `[^` and a part of a label.
/// An inline node without content is read as U+FFFC.
const typedReference = /\[\^([^\s[\]\uFFFC]*)$/

/// A footnote of the document, as an item of the menu.
interface MenuItem {
  label: string
  text: string
}

/// The typed text that the menu is open for.
interface Match {
  /// The position of the `[`.
  from: number
  /// The position of the cursor.
  to: number
  /// The text after `[^`.
  query: string
}

/// The text after `[^` before the start of the selection, also when the
/// menu cannot open there. It is `null` when there is no `[^`.
function queryOf(state: EditorState): string | null {
  const { $from } = state.selection
  if (!$from.parent.isTextblock) return null
  const before = $from.parent.textBetween(
    0,
    $from.parentOffset,
    undefined,
    '\uFFFC'
  )
  return typedReference.exec(before)?.[1] ?? null
}

function matchOf(state: EditorState): Match | null {
  const { selection } = state
  if (!selection.empty) return null
  const { $from } = selection
  const { parent } = $from
  if (!parent.isTextblock || parent.type.spec.code) return null
  if ($from.marks().some((mark) => mark.type.spec.code)) return null

  const before = parent.textBetween(0, $from.parentOffset, undefined, '\uFFFC')
  const match = typedReference.exec(before)
  // At the start of a text block, `[^1]: ` makes a definition.
  if (!match || match.index === 0) return null
  return {
    from: $from.pos - match[0].length,
    to: $from.pos,
    query: match[1] ?? '',
  }
}

function itemsOf(state: EditorState, query: string): MenuItem[] {
  const seen = new Set<string>()
  const items: MenuItem[] = []
  const text = query.toLowerCase()
  // A label is compared as markdown compares it, so `ß` finds `SS`.
  const label = footnoteKey(query)
  for (const { node, key } of definitionsOf(state.doc)) {
    // The first definition of a label is the one that markdown uses.
    if (seen.has(key)) continue
    seen.add(key)
    const item = {
      label: String(node.attrs.label),
      text: node.textContent,
    }
    if (key.includes(label) || item.text.toLowerCase().includes(text))
      items.push(item)
  }
  return items
}

class FootnoteMenuView implements PluginView {
  readonly #ctx: Ctx
  readonly #view: EditorView
  readonly #content: HTMLElement
  readonly #list: HTMLElement
  readonly #provider: TooltipProvider

  #match: Match | null = null
  #items: MenuItem[] = []
  #index = 0
  /// The id of the list. The ids of the options start with it.
  readonly #id = `footnote-menu-${Math.random().toString(36).slice(2)}`

  constructor(ctx: Ctx, view: EditorView) {
    this.#ctx = ctx
    this.#view = view
    this.#content = document.createElement('div')
    this.#content.className = 'milkdown-footnote-menu'
    this.#list = document.createElement('ul')
    this.#list.setAttribute('role', 'listbox')
    this.#list.id = this.#id
    this.#content.appendChild(this.#list)
    this.#provider = new TooltipProvider({
      content: this.#content,
      debounce: 0,
      offset: 6,
      shouldShow: () => false,
      floatingUIOptions: { placement: 'bottom-start' },
    })
    this.#provider.update(view)
  }

  get isOpen() {
    return this.#match != null
  }

  #hide() {
    this.#match = null
    this.#items = []
    this.#view.dom.removeAttribute('aria-controls')
    this.#view.dom.removeAttribute('aria-activedescendant')
    this.#provider.hide()
  }

  #draw() {
    this.#list.setAttribute(
      'aria-label',
      useCrepeLocale(this.#ctx)['footnote.menu']
    )
    this.#list.replaceChildren(
      ...this.#items.map((item, index) => {
        const option = document.createElement('li')
        option.setAttribute('role', 'option')
        option.id = `${this.#id}-${index}`
        option.setAttribute('aria-selected', String(index === this.#index))
        if (index === this.#index) option.classList.add('active')

        const label = document.createElement('span')
        label.className = 'footnote-menu-label'
        label.textContent = item.label
        const text = document.createElement('span')
        text.className = 'footnote-menu-text'
        text.textContent = item.text
        option.append(label, text)

        // The editor keeps the focus.
        option.addEventListener('mousedown', (event) => event.preventDefault())
        option.addEventListener('click', () => this.#select(index))
        return option
      })
    )
    this.#list.querySelector('.active')?.scrollIntoView?.({ block: 'nearest' })
    // The editor keeps the focus, so it tells which option is active.
    this.#view.dom.setAttribute('aria-controls', this.#id)
    this.#view.dom.setAttribute(
      'aria-activedescendant',
      `${this.#id}-${this.#index}`
    )
  }

  #select(index: number) {
    const item = this.#items[index]
    const match = this.#match
    const type = this.#view.state.schema.nodes[referenceName]
    if (!item || !match || !type) return
    this.#hide()
    this.#view.dispatch(
      this.#view.state.tr
        .replaceWith(match.from, match.to, type.create({ label: item.label }))
        .scrollIntoView()
    )
    this.#view.focus()
  }

  /// Take a key when the menu is open. It is true when the menu used the
  /// key.
  handleKeyDown(event: KeyboardEvent): boolean {
    if (!this.isOpen) return false
    // A key with a modifier, such as `Shift-Enter`, is for the editor.
    if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey)
      return false
    const count = this.#items.length
    switch (event.key) {
      case 'ArrowDown':
        this.#index = (this.#index + 1) % count
        this.#draw()
        return true
      case 'ArrowUp':
        this.#index = (this.#index - 1 + count) % count
        this.#draw()
        return true
      case 'Enter':
      case 'Tab':
        this.#select(this.#index)
        return true
      case 'Escape':
        this.#view.dispatch(
          this.#view.state.tr.setMeta(menuKey, this.#match?.from ?? null)
        )
        this.#hide()
        return true
      default:
        return false
    }
  }

  update = (view: EditorView, prevState?: EditorState) => {
    const match = view.editable ? matchOf(view.state) : null
    if (!match) return this.#hide()
    if (match.from === menuKey.getState(view.state)) return this.#hide()
    // The menu opens for text that is typed, not for text that the
    // cursor comes to.
    const changed = !!prevState && prevState.doc !== view.state.doc
    // A change in another part of the document is not typed text: the
    // text after `[^` is the same as before.
    const typed = changed && queryOf(prevState) !== match.query
    if (!this.isOpen && !typed) return
    // The cursor went to another `[^` that is in the text.
    if (!changed && match.from !== this.#match?.from) return this.#hide()

    const items = itemsOf(view.state, match.query)
    if (items.length === 0) return this.#hide()

    if (match.query !== this.#match?.query) this.#index = 0
    this.#match = match
    this.#items = items
    this.#index = Math.min(this.#index, items.length - 1)
    this.#draw()
    this.#provider.show(
      {
        getBoundingClientRect: () => posToDOMRect(view, match.from, match.to),
      },
      view
    )
  }

  destroy = () => {
    // The editor can stay when this view goes away.
    this.#hide()
    this.#provider.destroy()
    this.#content.remove()
  }
}

/// A menu of the footnotes of the document. It opens under the cursor
/// when `[^` is typed in the text, so that the user can add a reference
/// to a footnote that is far away. More text filters the footnotes by
/// their labels and their content.
///
/// - `ArrowDown` and `ArrowUp` move in the menu.
/// - `Enter`, `Tab` or a click adds a reference to the footnote.
/// - `Escape` closes the menu.
///
/// The menu is not shown when no footnote fits the text. A label that is
/// typed in full, as in `[^1]`, still makes a reference.
export const footnoteMenu = $prose((ctx) => {
  let menu: FootnoteMenuView | null = null
  return new Plugin<number | null>({
    key: menuKey,
    state: {
      init: () => null,
      apply: (tr, dismissed) => {
        const next: number | null | undefined = tr.getMeta(menuKey)
        if (next !== undefined) return next
        if (dismissed == null || !tr.docChanged) return dismissed
        // The `[` moves with the text before it, and goes away with it.
        const result = tr.mapping.mapResult(dismissed, 1)
        if (result.deleted) return null
        const end = Math.min(result.pos + 2, tr.doc.content.size)
        return tr.doc.textBetween(result.pos, end) === '[^' ? result.pos : null
      },
    },
    props: {
      handleKeyDown: (_view, event) => menu?.handleKeyDown(event) ?? false,
    },
    view: (view) => {
      const created = new FootnoteMenuView(ctx, view)
      menu = created
      return {
        update: created.update,
        destroy: () => {
          created.destroy()
          if (menu === created) menu = null
        },
      }
    },
  })
})

withMeta(footnoteMenu, {
  displayName: 'Prose<footnoteMenu>',
  group: 'Footnote',
})
