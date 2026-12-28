import type { Ctx } from '@milkdown/kit/ctx'
import type { EditorView } from '@milkdown/kit/prose/view'

import { commandsCtx, editorHistoryCtx } from '@milkdown/kit/core'
import { TooltipProvider } from '@milkdown/kit/plugin/tooltip'
import {
  addFootnoteDefinitionCommand,
  footnoteKey,
  goToFootnoteDefinitionCommand,
} from '@milkdown/kit/preset/gfm'
import { baseKeymap, toggleMark } from '@milkdown/kit/prose/commands'
import { keymap } from '@milkdown/kit/prose/keymap'
import { Fragment, type Node, Slice } from '@milkdown/kit/prose/model'
import {
  type Command,
  EditorState,
  NodeSelection,
  Plugin,
  PluginKey,
  type PluginView,
  type Transaction,
} from '@milkdown/kit/prose/state'
import { StepMap } from '@milkdown/kit/prose/transform'
import { EditorView as ProseView } from '@milkdown/kit/prose/view'
import { $prose } from '@milkdown/kit/utils'

import { arrowDownwardIcon, plusIcon, removeIcon } from '../../icons'
import { withMeta } from '../../utils'
import { useCrepeLocale } from '../slice'
import {
  type DefinitionAt,
  definitionName,
  definitionsOf,
  iconButton,
  imageNames,
  imagePlaceholder,
  referenceName,
} from './shared'

// The content without its footnote definitions: the blocks of a definition
// take its place.
function withoutDefinitions(fragment: Fragment): Fragment {
  const nodes: Node[] = []
  fragment.forEach((node) => {
    if (node.type.name === definitionName)
      withoutDefinitions(node.content).forEach((child) => nodes.push(child))
    else if (node.isLeaf || node.isText) nodes.push(node)
    else nodes.push(node.copy(withoutDefinitions(node.content)))
  })
  return Fragment.fromArray(nodes)
}

// How many of the nodes that are open at one side of a slice are footnote
// definitions.
function openDefinitions(slice: Slice, atStart: boolean): number {
  let count = 0
  let node = atStart ? slice.content.firstChild : slice.content.lastChild
  const open = atStart ? slice.openStart : slice.openEnd
  for (let depth = 0; node && depth < open; depth++) {
    if (node.type.name === definitionName) count += 1
    node = atStart ? node.firstChild : node.lastChild
  }
  return count
}

const referenceSelector = `sup[data-type="${referenceName}"]`

/// The time that the pointer has to go from a reference to its tooltip.
const hideDelay = 200

/// The meta of a transaction of the inner editor that comes from the
/// document, so that it is not sent back to the document.
const fromDocument = 'fromDocument'

/// The keys of the marks in the inner editor, by the name of the mark.
const markKeys: Record<string, string> = {
  strong: 'Mod-b',
  emphasis: 'Mod-i',
  inlineCode: 'Mod-e',
}

class FootnoteTooltipView implements PluginView {
  readonly #ctx: Ctx
  readonly #view: EditorView
  readonly #content: HTMLElement
  readonly #provider: TooltipProvider

  /// The DOM of the reference that the tooltip is shown for.
  #reference: Element | null = null
  /// Whether the tooltip is shown for a selected reference. Then it stays
  /// when the pointer leaves.
  #pinned = false
  #hideTimer: ReturnType<typeof setTimeout> | null = null
  /// The editor in the tooltip. It holds the content of the definition.
  #inner: ProseView | null = null
  /// What the tooltip was drawn for. It is drawn again only when this
  /// changes, so that the inner editor keeps its selection and focus.
  #drawn = ''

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
    this.#content.addEventListener('focusout', this.#hideLater)
  }

  #definitionOf(label: string): DefinitionAt | undefined {
    return definitionsOf(this.#view.state.doc).find(
      ({ key }) => key === footnoteKey(label)
    )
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
    // The tooltip does not go to another reference while a footnote is
    // edited in it.
    if (this.#pinned || this.#hasFocus()) return
    const at = this.#posOf(dom)
    if (at == null) return
    this.#reference = dom
    this.#show(at)
  }

  /// The position of the reference that `dom` shows. It is `null` when
  /// the editor does not show a reference with `dom`.
  #posOf(dom: Element | null): number | null {
    if (!dom || !this.#view.dom.contains(dom)) return null
    // For a node without content, the position is before or after it.
    const pos = this.#view.posAtDOM(dom, 0)
    return [pos, pos - 1].find((x) => this.#referenceAt(x)) ?? null
  }

  readonly #onMouseOut = (event: MouseEvent) => {
    if (!(event.target instanceof Element)) return
    if (event.target.closest(referenceSelector)) this.#hideLater()
  }

  /// The focus is in the tooltip: in its editor or on one of its buttons.
  #hasFocus(): boolean {
    const root = this.#content.getRootNode()
    const active =
      root instanceof Document || root instanceof ShadowRoot
        ? root.activeElement
        : null
    return !!active && this.#content.contains(active)
  }

  readonly #keep = () => {
    if (this.#hideTimer != null) clearTimeout(this.#hideTimer)
    this.#hideTimer = null
  }

  readonly #hideLater = () => {
    this.#keep()
    if (this.#pinned) return
    this.#hideTimer = setTimeout(() => {
      // The tooltip stays while the focus is in it.
      if (!this.#hasFocus()) this.#hide()
    }, hideDelay)
  }

  readonly #hide = () => {
    this.#keep()
    this.#reference = null
    this.#pinned = false
    this.#drawn = ''
    this.#inner?.destroy()
    this.#inner = null
    this.#provider.hide()
  }

  /// Make the editor of the tooltip. It has the schema of the document
  /// and a small keymap of its own: the keys of the document run their
  /// commands on the document, not on this editor.
  #createInner(mount: HTMLElement, label: string, definition: DefinitionAt) {
    const view = this.#view
    const { schema } = view.state
    const outer =
      (name: 'undo' | 'redo'): Command =>
      () =>
        this.#ctx
          .get(editorHistoryCtx)
          ?.[name](view.state, view.dispatch, view) ?? false
    const marks: Record<string, Command> = {}
    for (const [name, key] of Object.entries(markKeys)) {
      const type = schema.marks[name]
      if (type) marks[key] = toggleMark(type)
    }

    const inner: ProseView = new ProseView(mount, {
      state: EditorState.create({
        doc: schema.topNodeType.create(null, definition.node.content),
        plugins: [
          keymap({
            'Mod-z': outer('undo'),
            'Shift-Mod-z': outer('redo'),
            'Mod-y': outer('redo'),
            Escape: () => {
              this.#hide()
              view.focus()
              return true
            },
            ...marks,
          }),
          keymap(baseKeymap),
        ],
      }),
      editable: () => view.editable,
      // The document can change or refuse pasted HTML before it is
      // parsed. This editor follows the same rule.
      transformPastedHTML: (html: string) => {
        view.someProp('transformPastedHTML', (transform) => {
          html = transform(html, view)
        })
        return html
      },
      // A pasted definition would be a second definition in this one:
      // its text is kept, and the definition around it is not. That is
      // done first, so that the paste rules of the document, which run
      // after it, do not leave out a definition with its text.
      transformPasted: (slice: Slice, _inner: ProseView, plain: boolean) => {
        const content = withoutDefinitions(slice.content)
        // Each side stays as open as it was, without the definitions.
        let pasted = content.eq(slice.content)
          ? slice
          : new Slice(
              content,
              slice.openStart - openDefinitions(slice, true),
              slice.openEnd - openDefinitions(slice, false)
            )
        view.someProp('transformPasted', (transform) => {
          pasted = transform(pasted, view, plain)
        })
        return pasted
      },
      // The editor in the tooltip loads no image.
      nodeViews: Object.fromEntries(
        imageNames.map((name) => [
          name,
          (node: Node) => ({ dom: imagePlaceholder(node) }),
        ])
      ),
      attributes: {
        'aria-label': useCrepeLocale(this.#ctx)['footnote.content'],
      },
      dispatchTransaction: (tr: Transaction) => {
        const { state, transactions } = inner.state.applyTransaction(tr)
        inner.updateState(state)
        if (tr.getMeta(fromDocument)) return

        // The definition can be at another position now.
        const target = this.#definitionOf(label)
        if (!target) return
        const offset = StepMap.offset(target.pos + 1)
        const outerTr = view.state.tr
        for (const transaction of transactions)
          for (const step of transaction.steps) {
            const mapped = step.map(offset)
            if (mapped) outerTr.step(mapped)
          }
        if (!outerTr.docChanged) return
        view.dispatch(outerTr)
        // The document can refuse the change, for example while a diff is
        // open. This editor then shows the content of the document again.
        // The dispatch can also put another editor in the tooltip.
        if (this.#inner !== inner) return
        const now = this.#definitionOf(label)
        if (now) this.#syncInner(now)
      },
    })
    return inner
  }

  /// Give the inner editor the content of the definition, after a change
  /// of the document that did not come from the inner editor.
  #syncInner(definition: DefinitionAt) {
    const inner = this.#inner
    if (!inner) return
    const next = definition.node.content
    const current = inner.state.doc.content
    const start = next.findDiffStart(current)
    if (start == null) return

    let { a: endNext, b: endCurrent } = next.findDiffEnd(current)!
    const overlap = start - Math.min(endNext, endCurrent)
    if (overlap > 0) {
      endNext += overlap
      endCurrent += overlap
    }
    inner.dispatch(
      inner.state.tr
        .replace(start, endCurrent, definition.node.slice(start, endNext))
        .setMeta(fromDocument, true)
    )
  }

  #show(pos: number) {
    const node = this.#referenceAt(pos)
    if (!node) return this.#hide()

    this.#render(node)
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

  #render(reference: Node) {
    const view = this.#view
    const locale = useCrepeLocale(this.#ctx)
    const commands = this.#ctx.get(commandsCtx)
    const label = String(reference.attrs.label)
    const definition = this.#definitionOf(label)

    // The same tooltip as before: only the content can be different.
    // The position is not a part of it: it changes when the definition is
    // before the reference and is edited in the tooltip.
    const drawn = [label, !!definition, view.editable].join(':')
    if (drawn === this.#drawn) {
      if (definition) this.#syncInner(definition)
      return
    }
    this.#drawn = drawn
    this.#inner?.destroy()
    this.#inner = null

    const preview = document.createElement('div')
    preview.className = 'footnote-preview'
    if (definition) {
      this.#inner = this.#createInner(preview, label, definition)
    } else {
      preview.classList.add('footnote-missing')
      preview.textContent = locale['footnote.missing']
    }

    const actions = document.createElement('div')
    actions.className = 'footnote-actions'
    const run = (action: (at: number | null) => void) => () => {
      // The position of the reference now, before the tooltip forgets it.
      const at = this.#posOf(this.#reference)
      this.#hide()
      action(at)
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
          run((at) => {
            // The document can change while the tooltip is shown.
            const node = this.#referenceAt(at)
            if (node && at != null)
              view.dispatch(view.state.tr.delete(at, at + node.nodeSize))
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
      const dom = view.nodeDOM(selection.from)
      this.#reference = dom instanceof Element ? dom : null
      this.#show(selection.from)
      return
    }

    // The tooltip of a reference that was selected stays while the
    // footnote is edited in it.
    if (this.#pinned && !this.#hasFocus()) return this.#hide()
    this.#pinned = false
    if (!this.#reference) return
    // Draw the tooltip again, because the definition and the position of
    // the reference can be different now. The position comes from the
    // DOM of the reference, which the editor keeps while the reference is
    // in the document.
    const at = this.#posOf(this.#reference)
    if (at == null) this.#hide()
    else this.#show(at)
  }

  destroy = () => {
    this.#keep()
    this.#view.dom.removeEventListener('mouseover', this.#onMouseOver)
    this.#view.dom.removeEventListener('mouseout', this.#onMouseOut)
    this.#inner?.destroy()
    this.#provider.destroy()
    this.#content.remove()
  }
}

/// A tooltip on a footnote reference. It is shown when the pointer is on
/// the reference and when the reference is selected. It has a small
/// editor with the content of the definition, a button to go to the
/// definition and a button to remove the reference. For a reference
/// without a definition, it has a button to add the definition.
///
/// The editor in the tooltip changes the definition in the document, and
/// a change of the definition shows in the tooltip. It has the keys for
/// bold, italic, inline code, undo and redo. Other formats are made at
/// the definition in the document.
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
