import type { MarkdownSource } from '@milkdown/transformer'

import { Plugin, PluginKey } from '@milkdown/prose/state'

import type { ParsedSources } from '../__internal__'

/// The markdown sources that an editor state keeps for its document.
export interface MarkdownSourceState {
  /// The markdown that the document was last loaded from.
  readonly current: MarkdownSource | null
  /// The markdown that the document was loaded from before that. An undo
  /// can bring that document back.
  readonly previous: MarkdownSource | null
}

/// The transaction meta that replaces the markdown source of a document.
/// Set it with `markdownSourceKey` as the key. A `source` of `null` makes
/// the editor forget every source.
///
/// ```typescript
/// const { doc, source } = ctx.get(sourceParserCtx)(markdown)
/// tr.setMeta(markdownSourceKey, { source })
/// ```
export interface MarkdownSourceMeta {
  source: MarkdownSource | null
}

/// The key of the prosemirror plugin that keeps the markdown sources.
/// The plugin exists only when `preserveSourceCtx` is `true`.
///
/// ```typescript
/// const sources = markdownSourceKey.getState(view.state)
/// ```
export const markdownSourceKey = new PluginKey<MarkdownSourceState>(
  'MILKDOWN_MARKDOWN_SOURCE'
)

const none: MarkdownSourceState = { current: null, previous: null }

/// @internal
/// The plugin never changes the document. `sources` has the markdown of
/// the documents of this editor.
export function createMarkdownSourcePlugin(sources: ParsedSources) {
  return new Plugin<MarkdownSourceState>({
    key: markdownSourceKey,
    state: {
      init: (_, instance) => {
        const current = sources.get(instance.doc)
        return current ? { current, previous: null } : none
      },
      apply: (tr, value) => {
        const meta = tr.getMeta(markdownSourceKey) as
          | MarkdownSourceMeta
          | undefined
        if (!meta) return value
        // A new object every time, so the view below sees each request
        // to forget, also when there was no current source.
        if (!meta.source) return { current: null, previous: null }
        return {
          current: meta.source,
          // An undo can only bring back a document that a change replaced.
          // A source that is set for the document as it is replaces none.
          previous: tr.docChanged ? value.current : value.previous,
        }
      },
    },
    view: () => ({
      update: (view, prevState) => {
        const { state } = view
        const now = markdownSourceKey.getState(state)
        // The plugin state only changes when a transaction names a source.
        if (!now || now === markdownSourceKey.getState(prevState)) return

        // Without a source the editor forgets all of them: the ones of
        // documents that an undo could bring back, and the ones of
        // documents that were parsed but never shown.
        if (!now.current) sources.clear()
        // A source can be set for a document that stays as it is, with
        // `setMarkdownSource`. The nodes of the document then stand for
        // that source, and no longer for the markdown they were parsed
        // from.
        else if (state.doc === prevState.doc)
          sources.attach(state.doc, now.current)
      },
    }),
  })
}
