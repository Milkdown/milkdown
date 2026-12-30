import type { SliceType } from '@milkdown/ctx'
import type { Node, Schema } from '@milkdown/prose/model'
import type { EditorState } from '@milkdown/prose/state'
import type { EditorView } from '@milkdown/prose/view'
import type {
  MarkdownSource,
  Parser,
  RemarkParser,
  Serializer,
} from '@milkdown/transformer'

import { createSlice } from '@milkdown/ctx'
import { ctxCallOutOfScope } from '@milkdown/exception'
import remarkParse from 'remark-parse'
import remarkStringify from 'remark-stringify'
import { unified } from 'unified'

import type { Editor } from '../editor'
import type { MarkdownSourceState } from '../protocol/markdown-source'

/// @internal
/// The value of a slice of a function before its plugin ran.
export const outOfScope = (() => {
  throw ctxCallOutOfScope()
}) as (...args: any[]) => never

/// A slice which contains the editor view instance.
export const editorViewCtx = createSlice({} as EditorView, 'editorView')

/// A slice which contains the editor state.
export const editorStateCtx = createSlice({} as EditorState, 'editorState')

/// A slice which stores the editor instance.
export const editorCtx = createSlice({} as Editor, 'editor')

/// A slice which stores the remark instance.
export const remarkCtx: SliceType<RemarkParser, 'remark'> = createSlice(
  unified().use(remarkParse).use(remarkStringify),
  'remark'
)

/// A slice which contains the actually root element.
export const rootDOMCtx = createSlice(null as unknown as HTMLElement, 'rootDOM')

/// A slice which contains the schema.
export const schemaCtx = createSlice({} as Schema, 'schema')

/// A slice which contains the parser.
export const parserCtx = createSlice<Parser, 'parser'>(outOfScope, 'parser')

/// A slice which contains the serializer.
export const serializerCtx = createSlice<Serializer, 'serializer'>(
  outOfScope,
  'serializer'
)

/// The serializer of a whole document. It takes the document and the
/// markdown sources of the editor state that the document belongs to.
/// Without sources it writes what the serializer in `serializerCtx` writes.
export type DocumentSerializer = (
  doc: Node,
  sources?: MarkdownSourceState | null
) => string

/// A slice which contains the document serializer. `getMarkdown` and the
/// `markdownUpdated` listener use it to serialize the whole document.
///
/// When the document still has the content of one of its markdown sources,
/// the document serializer gives the text of that source back, byte for
/// byte. When the document was edited, it serializes the blocks that
/// changed and keeps the text that every other block had in the source.
/// It only keeps a text that still reads the same in its new place, and
/// it writes the whole document with the serializer in `serializerCtx`
/// when that slice was replaced.
///
/// ```typescript
/// const { state } = ctx.get(editorViewCtx)
/// const serialize = ctx.get(documentSerializerCtx)
/// const markdown = serialize(state.doc, markdownSourceKey.getState(state))
/// ```
export const documentSerializerCtx = createSlice<
  DocumentSerializer,
  'documentSerializer'
>(outOfScope, 'documentSerializer')

/// What the source parser gives for a markdown text.
export interface ParsedMarkdown {
  /// The document, the same one that the parser in `parserCtx` gives.
  doc: Node
  /// The markdown source of the document. It is `null` when source
  /// preservation is off, and for an input that is not a string.
  source: MarkdownSource | null
}

/// The source parser type. It parses markdown the way the parser in
/// `parserCtx` does, and it also tells the markdown source of the result.
export type SourceParser = (markdown: string) => ParsedMarkdown

/// A slice which contains the source parser. The editor loads markdown
/// with it. Use it instead of the parser in `parserCtx` to load markdown
/// in a way of your own, when the editor should keep that markdown. The
/// parser in `parserCtx` keeps nothing: it also parses text that never
/// becomes the document, such as a paste or an inserted snippet.
///
/// The sources belong to one editor. Another editor on the same page has
/// a source parser and sources of its own.
///
/// ```typescript
/// const { doc, source } = ctx.get(sourceParserCtx)(markdown)
/// view.dispatch(
///   view.state.tr
///     .replace(0, view.state.doc.content.size, new Slice(doc.content, 0, 0))
///     .setMeta(markdownSourceKey, { source })
/// )
/// ```
export const sourceParserCtx = createSlice<SourceParser, 'sourceParser'>(
  outOfScope,
  'sourceParser'
)
