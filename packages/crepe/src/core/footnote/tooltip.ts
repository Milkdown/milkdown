import type { Ctx } from '@milkdown/kit/ctx'
import type { Node } from '@milkdown/kit/prose/model'
import type { EditorView } from '@milkdown/kit/prose/view'

import { commandsCtx } from '@milkdown/kit/core'
import { TooltipProvider } from '@milkdown/kit/plugin/tooltip'
import {
  addFootnoteDefinitionCommand,
  footnoteKey,
  goToFootnoteDefinitionCommand,
} from '@milkdown/kit/preset/gfm'
import { DOMSerializer } from '@milkdown/kit/prose/model'
import {
  NodeSelection,
  Plugin,
  PluginKey,
  type PluginView,
} from '@milkdown/kit/prose/state'
import { $prose } from '@milkdown/kit/utils'

import { arrowDownwardIcon, plusIcon, removeIcon } from '../../icons'
import { withMeta } from '../../utils'
import { useCrepeLocale } from '../slice'
import {
  definitionsOf,
  iconButton,
  imageNames,
  imagePlaceholder,
  referenceName,
} from './shared'

const referenceSelector = `sup[data-type="${referenceName}"]`

/// The time that the pointer has to go from a reference to its tooltip.
const hideDelay = 200

class FootnoteTooltipView implements PluginView {
  readonly #ctx: Ctx
  readonly #view: EditorView
  readonly #content: HTMLElement
  readonly #provider: TooltipProvider

  /// The DOM of the reference that the pointer is on.
  #hovered: Element | null = null
  /// Whether the tooltip is shown for a selected reference. Then it stays
  /// when the pointer leaves.
  #pinned = false
  #hideTimer: ReturnType<typeof setTimeout> | null = null

  constructor(ctx: Ctx, view: EditorView) {
    this.#ctx = ctx
    this.#view = view
    this.#content = document.createElement('div')
    this.#content.className = 'milkdown-footnote-tooltip'
    this.#provider = new TooltipProvider({
      content: this.#content,
      debounce: 0,
      offset: 6,
      shouldShow: () => false,
    })
    this.#provider.update(view)

    view.dom.addEventListener('mouseover', this.#onMouseOver)
    view.dom.addEventListener('mouseout', this.#onMouseOut)
    this.#content.addEventListener('mouseenter', this.#keep)
    this.#content.addEventListener('mouseleave', this.#hideLater)
  }

  #referenceAt(pos: number | null): Node | null {
    if (pos == null || pos < 0 || pos >= this.#view.state.doc.content.size)
      return null
    const node = this.#view.state.doc.nodeAt(pos)
    return node?.type.name === referenceName ? node : null
  }

  readonly #onMouseOver = (event: MouseEvent) => {
    if (!(event.target instanceof Element)) return
    const dom = event.target.closest(referenceSelector)
    if (!dom || !this.#view.dom.contains(dom)) return

    this.#keep()
    if (this.#pinned) return
    const at = this.#posOf(dom)
    if (at == null) return
    this.#hovered = dom
    this.#show(at)
  }

  /// The position of the reference that `dom` shows. It is `null` when
  /// the editor does not show a reference with `dom`.
  #posOf(dom: Element): number | null {
    if (!this.#view.dom.contains(dom)) return null
    // For a node without content, the position is before or after it.
    const pos = this.#view.posAtDOM(dom, 0)
    return [pos, pos - 1].find((x) => this.#referenceAt(x)) ?? null
  }

  readonly #onMouseOut = (event: MouseEvent) => {
    if (!(event.target instanceof Element)) return
    if (event.target.closest(referenceSelector)) this.#hideLater()
  }

  readonly #keep = () => {
    if (this.#hideTimer != null) clearTimeout(this.#hideTimer)
    this.#hideTimer = null
  }

  readonly #hideLater = () => {
    this.#keep()
    if (this.#pinned) return
    this.#hideTimer = setTimeout(this.#hide, hideDelay)
  }

  readonly #hide = () => {
    this.#keep()
    this.#hovered = null
    this.#pinned = false
    this.#provider.hide()
  }

  #show(pos: number) {
    const node = this.#referenceAt(pos)
    if (!node) return this.#hide()

    this.#render(node, pos)
    this.#provider.show(
      {
        getBoundingClientRect: () => {
          const dom = this.#view.nodeDOM(pos)
          return dom instanceof Element
            ? dom.getBoundingClientRect()
            : new DOMRect()
        },
      },
      this.#view
    )
  }

  #render(reference: Node, pos: number) {
    const view = this.#view
    const locale = useCrepeLocale(this.#ctx)
    const commands = this.#ctx.get(commandsCtx)
    const label = String(reference.attrs.label)
    const definition = definitionsOf(view.state.doc).find(
      ({ key }) => key === footnoteKey(label)
    )

    const preview = document.createElement('div')
    preview.className = 'footnote-preview'
    if (definition) {
      const { schema } = view.state
      const nodes = DOMSerializer.nodesFromSchema(schema)
      for (const name of imageNames)
        if (nodes[name]) nodes[name] = imagePlaceholder
      preview.appendChild(
        new DOMSerializer(
          nodes,
          DOMSerializer.marksFromSchema(schema)
        ).serializeFragment(definition.node.content)
      )
    } else {
      preview.classList.add('footnote-missing')
      preview.textContent = locale['footnote.missing']
    }

    const actions = document.createElement('div')
    actions.className = 'footnote-actions'
    const run = (action: () => void) => () => {
      this.#hide()
      action()
      view.focus()
    }
    if (definition) {
      actions.appendChild(
        iconButton(
          arrowDownwardIcon,
          locale['footnote.goToDefinition'],
          run(() => commands.call(goToFootnoteDefinitionCommand.key, label))
        )
      )
    } else if (view.editable) {
      actions.appendChild(
        iconButton(
          plusIcon,
          locale['footnote.addDefinition'],
          run(() => commands.call(addFootnoteDefinitionCommand.key, label))
        )
      )
    }
    if (view.editable) {
      actions.appendChild(
        iconButton(
          removeIcon,
          locale['footnote.removeReference'],
          run(() => {
            // The document can change while the tooltip is shown.
            const node = this.#referenceAt(pos)
            if (node)
              view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize))
          })
        )
      )
    }

    this.#content.replaceChildren(preview, actions)
  }

  update = (view: EditorView) => {
    const { selection } = view.state
    if (
      selection instanceof NodeSelection &&
      selection.node.type.name === referenceName
    ) {
      // The pointer can have left a reference a moment before.
      this.#keep()
      this.#pinned = true
      this.#show(selection.from)
      return
    }

    if (this.#pinned) return this.#hide()
    if (!this.#hovered) return
    // The tooltip of a hovered reference: draw it again, because its
    // definition and its position can be different now. The position
    // comes from its DOM, which the editor keeps while the reference is
    // in the document.
    const at = this.#posOf(this.#hovered)
    if (at == null) this.#hide()
    else this.#show(at)
  }

  destroy = () => {
    this.#keep()
    this.#view.dom.removeEventListener('mouseover', this.#onMouseOver)
    this.#view.dom.removeEventListener('mouseout', this.#onMouseOut)
    this.#provider.destroy()
    this.#content.remove()
  }
}

/// A tooltip on a footnote reference. It is shown when the pointer is on
/// the reference and when the reference is selected. It shows the content
/// of the definition, and has a button to go to the definition and a
/// button to remove the reference. For a reference without a definition,
/// it has a button to add the definition.
export const footnoteTooltip = $prose(
  (ctx) =>
    new Plugin({
      key: new PluginKey('CREPE_FOOTNOTE_TOOLTIP'),
      view: (view) => new FootnoteTooltipView(ctx, view),
    })
)

withMeta(footnoteTooltip, {
  displayName: 'Prose<footnoteTooltip>',
  group: 'Footnote',
})
