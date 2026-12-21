import type { Node } from '@milkdown/kit/prose/model'

import { commandsCtx } from '@milkdown/kit/core'
import {
  getFootnoteState,
  goToFootnoteReferenceCommand,
  removeUnreferencedFootnotesCommand,
} from '@milkdown/kit/preset/gfm'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { $prose } from '@milkdown/kit/utils'

import { arrowUpwardIcon, removeIcon } from '../../icons'
import { withMeta } from '../../utils'
import { useCrepeLocale } from '../slice'
import { type DefinitionAt, definitionsOf, iconButton } from './shared'

/// The buttons of a footnote definition:
///
/// - A definition with a reference has a button to go back to the first
///   reference.
/// - A definition without a reference has a button to remove it.
///
/// The definition around the selection has the class `footnote-active`.
export const footnoteDefinitionActions = $prose((ctx) => {
  // The definitions are found again only when the document changes.
  let cache: { doc: Node; definitions: DefinitionAt[] } | null = null
  const definitionsIn = (doc: Node) => {
    if (cache?.doc !== doc) cache = { doc, definitions: definitionsOf(doc) }
    return cache.definitions
  }

  return new Plugin({
    key: new PluginKey('CREPE_FOOTNOTE_DEFINITION_ACTIONS'),
    props: {
      decorations: (state) => {
        const footnotes = getFootnoteState(state)
        if (!footnotes) return null

        // A button is made again when its text is different, such as
        // after a change of the locale.
        const locale = useCrepeLocale(ctx)
        const { from, to } = state.selection
        const decorations: Decoration[] = []
        for (const { node, pos, key } of definitionsIn(state.doc)) {
          const end = pos + node.nodeSize
          if (from > pos && to < end)
            decorations.push(
              Decoration.node(pos, end, { class: 'footnote-active' })
            )

          const label = String(node.attrs.label)
          const referenced = !footnotes.unreferenced.has(key)
          const title = referenced
            ? locale['footnote.goToReference']
            : locale['footnote.removeDefinition']
          decorations.push(
            Decoration.widget(
              pos + 1,
              (view) => {
                const commands = ctx.get(commandsCtx)
                const dom = document.createElement('div')
                dom.className = referenced
                  ? 'milkdown-footnote-actions'
                  : 'milkdown-footnote-actions footnote-remove'
                dom.contentEditable = 'false'
                dom.appendChild(
                  referenced
                    ? iconButton(arrowUpwardIcon, title, () => {
                        commands.call(goToFootnoteReferenceCommand.key, label)
                        view.focus()
                      })
                    : iconButton(removeIcon, title, () => {
                        if (!view.editable) return
                        commands.call(
                          removeUnreferencedFootnotesCommand.key,
                          label
                        )
                        view.focus()
                      })
                )
                return dom
              },
              {
                key: `${referenced ? 'back' : 'remove'}:${key}:${title}`,
                side: -1,
                ignoreSelection: true,
                stopEvent: () => true,
              }
            )
          )
        }
        return DecorationSet.create(state.doc, decorations)
      },
    },
  })
})

withMeta(footnoteDefinitionActions, {
  displayName: 'Prose<footnoteDefinitionActions>',
  group: 'Footnote',
})
