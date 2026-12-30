import type { Ctx } from '@milkdown/kit/ctx'
import type { EmojiSuggestion } from '@milkdown/kit/plugin/emoji'
import type {
  EditorState,
  PluginView,
  Transaction,
} from '@milkdown/kit/prose/state'
import type { Mappable } from '@milkdown/kit/prose/transform'
import type { EditorView } from '@milkdown/kit/prose/view'

import { shift } from '@floating-ui/dom'
import { slashFactory, SlashProvider } from '@milkdown/kit/plugin/slash'
import { isHistoryTransaction } from '@milkdown/kit/prose/history'
import { StepMap } from '@milkdown/kit/prose/transform'

import { useCrepeLocale } from '../../core/slice'
import { withMeta } from '../../utils'

const MAX_ITEMS = 8

/// The start of a typed shortcode: a `:` and two characters or more. A `:`
/// in a word, such as in `10:30`, or after another `:`, such as in
/// `std::move`, starts no shortcode. The names are ASCII, but the search of
/// a host can take the words of another language.
const typedShortcode = /(?:^|[^\w:]):([-+_\p{L}\p{M}\p{N}]{2,})$/u

/// The text that the menu is open for.
interface Match {
  /// The position of the `:`.
  from: number
  /// The position of the cursor.
  to: number
  /// The text after the `:`.
  query: string
}

interface MenuState {
  /// What the user types, or `null` when the menu is closed.
  match: Match | null
  /// The starts of the shortcodes whose menu was closed with Escape. The
  /// menu does not open again for them.
  dismissed: readonly number[]
}

export const emojiMenu = slashFactory<'CREPE_EMOJI', MenuState>('CREPE_EMOJI')

withMeta(emojiMenu[0], { group: 'Emoji' })
withMeta(emojiMenu[1], { group: 'Emoji' })

function matchOf(state: EditorState): Match | null {
  const { empty, $from } = state.selection
  const { parent } = $from
  if (!empty || !parent.isTextblock || parent.type.spec.code) return null
  const marks = state.storedMarks ?? $from.marks()
  if (marks.some((mark) => mark.type.spec.code)) return null

  const before = parent.textBetween(0, $from.parentOffset, undefined, '\uFFFC')
  // The slash menu can be open there, and it takes the same keys.
  if (before.startsWith('/')) return null
  const query = typedShortcode.exec(before)?.[1]
  if (!query) return null
  return { from: $from.pos - query.length - 1, to: $from.pos, query }
}

/// Whether a transaction comes from the shared document of a collaboration.
/// The meta of `y-prosemirror` is read by its string key, because that
/// package is optional.
function isFromCollab(tr: Transaction): boolean {
  return !!tr.getMeta('y-sync$')?.isChangeOrigin
}

/// Whether a transaction can be typed text. An undo, a redo and a change of
/// a collaborator are not.
function canBeTyped(tr: Transaction) {
  return tr.docChanged && !isHistoryTransaction(tr) && !isFromCollab(tr)
}

/// The mapping of the positions through a transaction. `y-prosemirror`
/// replaces the whole document for each change of a collaborator, so its
/// steps delete each position. There, the mapping comes from the part of the
/// document that is different.
function mappingOf(tr: Transaction): Mappable {
  if (!isFromCollab(tr)) return tr.mapping
  const start = tr.before.content.findDiffStart(tr.doc.content)
  const end = tr.before.content.findDiffEnd(tr.doc.content)
  if (start === null || !end) return StepMap.empty
  // The two ends can go over the start, for example in a repeated text.
  const overlap = Math.max(0, start - Math.min(end.a, end.b))
  return new StepMap([start, end.a + overlap - start, end.b + overlap - start])
}

function nextState(
  tr: Transaction,
  prev: MenuState,
  oldState: EditorState,
  newState: EditorState
): MenuState {
  if (tr.getMeta(emojiMenu.pluginKey()) === 'dismiss')
    return {
      match: null,
      dismissed: prev.match
        ? [...prev.dismissed, prev.match.from]
        : prev.dismissed,
    }

  // The `:` moves with the text before it, and goes away with it.
  const mapping = mappingOf(tr)
  const move = (pos: number) => {
    const result = mapping.mapResult(pos, 1)
    return result.deletedAfter ? null : result.pos
  }
  const dismissed = tr.docChanged
    ? prev.dismissed.map(move).filter((pos) => pos !== null)
    : prev.dismissed
  const match = matchOf(newState)
  if (!match || dismissed.includes(match.from))
    return { match: null, dismissed }

  // The menu opens for text that is typed, not for text that the cursor
  // comes to: there, the arrow keys move the cursor.
  const typed = canBeTyped(tr) && matchOf(oldState)?.query !== match.query
  const isOpen = !!prev.match && move(prev.match.from) === match.from
  return { match: typed || isOpen ? match : null, dismissed }
}

export type EmojiSearch = (keyword: string) => EmojiSuggestion[]

export function configureEmojiMenu(ctx: Ctx, search: EmojiSearch) {
  let menu: EmojiMenuView | null = null
  ctx.set(emojiMenu.key, {
    state: {
      init: () => ({ match: null, dismissed: [] }),
      apply: nextState,
    },
    props: {
      handleDOMEvents: {
        // `handleKeyDown` is too late: the plugins of the presets come
        // first, and in a table they take the arrow keys and Tab.
        keydown: (_view, event) => menu?.handleKeyDown(event) ?? false,
        blur: () => {
          menu?.hide()
          return false
        },
        // The provider does nothing during a composition, and its end can
        // come without a change of the document.
        compositionend: (view) => {
          menu?.update(view)
          return false
        },
      },
    },
    view: (view) => {
      const created = new EmojiMenuView(ctx, view, search)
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
}

class EmojiMenuView implements PluginView {
  readonly #ctx: Ctx
  readonly #view: EditorView
  readonly #search: EmojiSearch
  readonly #content: HTMLElement
  readonly #list: HTMLElement
  readonly #provider: SlashProvider

  #match: Match | null = null
  #items: EmojiSuggestion[] = []
  #index = 0
  /// The id of the list. The ids of the options start with it.
  readonly #id = `emoji-menu-${Math.random().toString(36).slice(2)}`

  constructor(ctx: Ctx, view: EditorView, search: EmojiSearch) {
    this.#ctx = ctx
    this.#view = view
    this.#search = search
    this.#list = document.createElement('ul')
    this.#list.setAttribute('role', 'listbox')
    this.#list.id = this.#id
    this.#content = document.createElement('div')
    this.#content.className = 'milkdown-emoji-menu'
    this.#content.dataset.show = 'false'
    this.#content.appendChild(this.#list)
    // The editor keeps the focus.
    this.#content.addEventListener('mousedown', (event) =>
      event.preventDefault()
    )
    this.#provider = new SlashProvider({
      content: this.#content,
      debounce: 20,
      offset: 6,
      middleware: [shift({ padding: 8 })],
      shouldShow: (view) =>
        this.#items.length > 0 &&
        this.#provider.getContent(view, (node) => node.isTextblock) != null,
    })
    // The editor keeps the focus, so it tells which option is active.
    this.#provider.onShow = () => {
      view.dom.setAttribute('aria-controls', this.#id)
      this.#activate(this.#index)
    }
    this.#provider.onHide = () => {
      view.dom.removeAttribute('aria-controls')
      view.dom.removeAttribute('aria-activedescendant')
    }
    this.update(view)
  }

  get #isOpen() {
    return this.#content.dataset.show === 'true'
  }

  update = (view: EditorView) => {
    const state: MenuState | undefined = emojiMenu
      .pluginKey()
      .getState(view.state)
    const match = (view.editable && state?.match) || null
    const isSame =
      match?.from === this.#match?.from && match?.query === this.#match?.query
    this.#match = match
    if (!isSame) {
      this.#items = match ? this.#search(match.query).slice(0, MAX_ITEMS) : []
      this.#draw()
    }
    if (this.#items.length === 0) this.#provider.hide()
    else this.#provider.update(view)
  }

  hide = () => this.#provider.hide()

  #draw() {
    this.#list.setAttribute(
      'aria-label',
      useCrepeLocale(this.#ctx)['emoji.menu']
    )
    this.#list.replaceChildren(
      ...this.#items.map((item, index) => {
        const option = document.createElement('li')
        option.setAttribute('role', 'option')
        option.id = `${this.#id}-${index}`

        const emoji = document.createElement('span')
        emoji.className = 'emoji-menu-emoji'
        emoji.textContent = item.emoji
        const name = document.createElement('span')
        name.className = 'emoji-menu-name'
        name.textContent = item.name
        option.append(emoji, name)

        option.addEventListener('click', () => this.#select(index))
        return option
      })
    )
    this.#activate(0)
  }

  #activate(index: number) {
    this.#index = index
    for (const [i, option] of [...this.#list.children].entries()) {
      option.classList.toggle('active', i === index)
      option.setAttribute('aria-selected', String(i === index))
    }
    if (this.#isOpen)
      this.#view.dom.setAttribute(
        'aria-activedescendant',
        `${this.#id}-${index}`
      )
  }

  #select(index: number) {
    const item = this.#items[index]
    const match = this.#match
    if (!item || !match) return
    this.#view.dispatch(
      this.#view.state.tr
        .insertText(item.emoji, match.from, match.to)
        .scrollIntoView()
    )
    this.#view.focus()
  }

  /// Take a key when the menu is open. It is true when the menu used the
  /// key.
  handleKeyDown(event: KeyboardEvent): boolean {
    if (!this.#isOpen || this.#view.composing || event.isComposing) return false
    // A key with a modifier, such as `Shift-Enter`, is for the editor.
    if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey)
      return false
    const count = this.#items.length
    switch (event.key) {
      case 'ArrowDown':
        this.#activate((this.#index + 1) % count)
        break
      case 'ArrowUp':
        this.#activate((this.#index - 1 + count) % count)
        break
      case 'Enter':
      case 'Tab':
        this.#select(this.#index)
        break
      case 'Escape':
        this.#view.dispatch(
          this.#view.state.tr.setMeta(emojiMenu.pluginKey(), 'dismiss')
        )
        break
      default:
        return false
    }
    event.preventDefault()
    return true
  }

  destroy = () => {
    this.#provider.hide()
    this.#provider.destroy()
    this.#content.remove()
  }
}
