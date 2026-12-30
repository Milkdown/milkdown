import type { SliceType } from '@milkdown/ctx'
import type { Node, Schema } from '@milkdown/prose/model'
import type { EditorState } from '@milkdown/prose/state'
import type { EditorView } from '@milkdown/prose/view'
import type {
  DocumentSerializer,
  MarkdownSource,
  Parser,
  RemarkParser,
  Serializer,
} from '@milkdown/transformer'

import { createLazySlice, createSlice } from '@milkdown/ctx'
import { createRemark } from '@milkdown/transformer'

import type { Editor } from '../editor'

import {
  EditorStateReady,
  EditorViewReady,
  ParserReady,
  SchemaReady,
  SerializerReady,
} from '../boot/timers'

/// A slice which contains the editor view instance.
export const editorViewCtx = createLazySlice<EditorView, 'editorView'>(
  'editorView',
  EditorViewReady
)

/// A slice which contains the editor state.
export const editorStateCtx = createLazySlice<EditorState, 'editorState'>(
  'editorState',
  EditorStateReady
)

/// A slice which stores the editor instance.
export const editorCtx = createLazySlice<Editor, 'editor'>('editor')

/// A slice which stores the remark instance.
export const remarkCtx: SliceType<RemarkParser, 'remark'> = createSlice(
  createRemark(),
  'remark'
)

/// A slice which contains the actually root element.
export const rootDOMCtx = createSlice(null as unknown as HTMLElement, 'rootDOM')

/// A slice which contains the schema.
export const schemaCtx = createLazySlice<Schema, 'schema'>(
  'schema',
  SchemaReady
)

/// A slice which contains the parser.
export const parserCtx = createLazySlice<Parser, 'parser'>(
  'parser',
  ParserReady
)

/// A slice which contains the serializer.
export const serializerCtx = createLazySlice<Serializer, 'serializer'>(
  'serializer',
  SerializerReady
)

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
export const documentSerializerCtx = createLazySlice<
  DocumentSerializer,
  'documentSerializer'
>('documentSerializer', SerializerReady)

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
export const sourceParserCtx = createLazySlice<SourceParser, 'sourceParser'>(
  'sourceParser',
  ParserReady
)
