import type {
  LanguageService,
  SemanticToken,
  SemanticTokenType,
} from '@mermaid-js/language-service'

import { highlightingFor } from '@codemirror/language'
import {
  type EditorState,
  type Extension,
  RangeSetBuilder,
  StateEffect,
} from '@codemirror/state'
import {
  Decoration,
  type DecorationSet,
  type EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view'
import { type Tag, tags } from '@lezer/highlight'

/// The tag of each type of token, so that the CodeMirror theme gives it
/// its color.
const typeTags: Record<SemanticTokenType, Tag> = {
  keyword: tags.keyword,
  string: tags.string,
  operator: tags.operator,
  number: tags.number,
  comment: tags.comment,
  variable: tags.propertyName,
  enumMember: tags.atom,
  macro: tags.macroName,
  function: tags.function(tags.variableName),
  node: tags.variableName,
  subgraph: tags.namespace,
  class: tags.className,
}

// A theme that changes gives other classes. A theme can style only some
// tags, so the key holds the class of each tag that a token can have. A
// class can hold spaces, so the key keeps the class of each tag apart.
const themeKey = (state: EditorState) =>
  JSON.stringify(
    Object.values(typeTags).map((tag) => highlightingFor(state, [tag]) ?? '')
  )

// Draws the tokens again after an async step, such as the load of the
// service, with no change to the text.
const refresh = StateEffect.define<null>()

/// Highlights a mermaid code block with the tokens of the language service
/// of Mermaid. Its parser is the one that draws the diagram, so it knows
/// every type of diagram, and a node from the text of its label. Until the
/// service is loaded, and for a type of diagram that it has no support for,
/// the block keeps the highlight of the stream parser.
///
/// Each editor makes its own highlighter, with its own language service,
/// so no state is shared between the editors of a page.
export function createSemanticHighlight(): Extension {
  let loading: Promise<LanguageService> | undefined

  // The language service of Mermaid is large, so it is loaded at the first
  // mermaid code block. A failed load is tried again at the next block.
  const loadService = (): Promise<LanguageService> => {
    loading ??= import('@mermaid-js/language-service').then(
      (module) => module.createLanguageService(),
      (error: unknown) => {
        loading = undefined
        throw error
      }
    )
    return loading
  }

  // The documents of one service need different uris.
  let documentCount = 0

  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet = Decoration.none
      private service: LanguageService | undefined
      private tokens: readonly SemanticToken[] = []
      private themeKey: string
      private destroyed = false
      private readonly preloaded = new Set<string>()
      private readonly uri = `mermaid-${++documentCount}`

      constructor(private readonly view: EditorView) {
        this.themeKey = themeKey(view.state)
        loadService().then(
          (service) => {
            if (this.destroyed) return
            this.service = service
            this.redraw()
          },
          // Without the service, the stream parser highlights the block.
          // Only a failed load is caught: an error of the redraw is a bug,
          // and it is reported.
          () => {}
        )
      }

      update(update: ViewUpdate) {
        if (!this.service) return
        if (update.docChanged) {
          this.parse(update.state)
          return
        }
        const key = themeKey(update.state)
        const isRefresh = update.transactions.some((tr) =>
          tr.effects.some((effect) => effect.is(refresh))
        )
        if (key !== this.themeKey || isRefresh) this.build(update.state)
      }

      destroy() {
        this.destroyed = true
        this.service?.close(this.uri)
      }

      private redraw() {
        this.parse(this.view.state)
        this.view.dispatch({ effects: refresh.of(null) })
      }

      private parse(state: EditorState) {
        const service = this.service!
        const snapshot = service.update(this.uri, state.doc.toString())
        const { type } = snapshot
        // The support of each type of diagram is loaded when a block first
        // has that type.
        if (!snapshot.facet && type && !this.preloaded.has(type)) {
          this.preloaded.add(type)
          void service.preload({ types: [type] }).then(() => {
            if (!this.destroyed) this.redraw()
          })
        }
        this.tokens = snapshot.facet ? snapshot.semanticTokens() : []
        this.build(state)
      }

      private build(state: EditorState) {
        this.themeKey = themeKey(state)
        const builder = new RangeSetBuilder<Decoration>()
        const length = state.doc.length
        for (const token of this.tokens) {
          const { start, end } = token.range
          if (start >= end || end > length) continue
          const className = highlightingFor(state, [typeTags[token.type]])
          if (className)
            builder.add(start, end, Decoration.mark({ class: className }))
        }
        this.decorations = builder.finish()
      }
    },
    { decorations: (plugin) => plugin.decorations }
  )
}
