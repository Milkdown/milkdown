import type { SliceType } from '@milkdown/ctx'
import type { EditorState } from '@milkdown/prose/state'
import type { DirectEditorProps } from '@milkdown/prose/view'
import type { JSONRecord, RemarkStringifyOptions } from '@milkdown/transformer'

import { createSlice } from '@milkdown/ctx'
import { createRemarkStringifyOptions } from '@milkdown/transformer'

type StateOptions = Parameters<typeof EditorState.create>[0]
type StateOptionsOverride = (prev: StateOptions) => StateOptions

type EditorOptions = Omit<DirectEditorProps, 'state'>

type RootType = Node | undefined | null | string

/// A value that the editor can make its first document from: a markdown
/// string, an element with the content as HTML, or the JSON of a document.
export type DefaultValue =
  | string
  | { type: 'html'; dom: HTMLElement }
  | { type: 'json'; value: JSONRecord }

/// A slice which contains the default value of the editor.
/// Can be markdown string, html string or json.
export const defaultValueCtx = createSlice('' as DefaultValue, 'defaultValue')

/// A slice which contains the options which is used to create the editor state.
export const editorStateOptionsCtx = createSlice<StateOptionsOverride>(
  (x) => x,
  'stateOptions'
)

/// A slice which contains the editor view options which will be passed to the
/// editor view.
export const editorViewOptionsCtx = createSlice(
  {} as Partial<EditorOptions>,
  'editorViewOptions'
)

/// A slice which contains the value to get the root element.
/// Can be a selector string, a node or null.
/// If it's null, the editor will be created in the body.
/// It defaults to null.
export const rootCtx = createSlice(null as RootType, 'root')

/// A slice which contains the root element attributes.
/// You can add attributes to the root element by this slice.
export const rootAttrsCtx = createSlice(
  {} as Record<string, string>,
  'rootAttrs'
)

/// A slice which turns on source preservation. It is `false` by default.
///
/// The serializer normalizes what it writes: `- a` becomes `* a`, a table
/// gets padded, a reference link becomes an inline link. With this slice
/// set to `true`, the editor remembers the markdown that the document was
/// loaded from. `getMarkdown` and the `markdownUpdated` listener then keep
/// as much of that markdown as they can:
///
/// - A document that was not edited comes back as the markdown it was
///   loaded from, byte for byte.
/// - In a document that was edited, the serializer writes the top-level
///   blocks that changed. Every other block keeps the text it had where
///   that is possible, and so do the blank lines between two blocks that
///   are both kept. Text that has no node of its own, such as a link
///   definition, stays as long as a kept block needs it.
///
///   A block is written again when its place in the markdown is not
///   known, or when its text would read differently next to a new
///   neighbor. When no result reads back as the document, the whole
///   document is written in its normalized form.
///
/// The markdown that comes out depends on the markdown that the editor
/// was loaded from. Editors that share a document through a collaboration
/// provider can each have another source, or none. Leave this off there,
/// or give every editor the same source with `setMarkdownSource`.
///
/// The editor reads this slice once, when it creates the editor state.
/// Set it in `editor.config`:
///
/// ```typescript
/// Editor.make().config((ctx) => {
///   ctx.set(preserveSourceCtx, true)
/// })
/// ```
export const preserveSourceCtx = createSlice(false, 'preserveSource')

/// A slice which stores the remark stringify options.
///
/// These options decide how the serializer writes markdown. The ones that
/// people ask for most:
///
/// - `bullet`: the marker of a bullet list, `*` by default. Set `-` to
///   write `- item`. With the commonmark preset, a list that was parsed
///   from markdown or typed with a marker keeps its own marker, so this
///   is for the lists that have none, for example one that a command
///   made.
/// - `bulletOrdered`: the delimiter of an ordered list, `.` by default.
///   With the commonmark preset, a list that was parsed from markdown
///   keeps its own delimiter.
/// - `rule`: the marker of a thematic break, `*` by default.
/// - `resourceLink`: write `[https://a.b](https://a.b)` instead of the
///   autolink `<https://a.b>`.
/// - `listItemIndent`, `fence`, `emphasis`, `strong`, `setext`,
///   `incrementListMarker`: see
///   [the options of mdast-util-to-markdown](https://github.com/syntax-tree/mdast-util-to-markdown#options).
///
/// Update the slice instead of replacing it, so the handlers that the
/// editor needs stay in place:
///
/// ```typescript
/// ctx.update(remarkStringifyOptionsCtx, (prev) => ({ ...prev, bullet: '-' }))
/// ```
///
/// To keep markdown as it was written instead of normalizing it, see
/// `preserveSourceCtx`.
export const remarkStringifyOptionsCtx: SliceType<
  RemarkStringifyOptions,
  'remarkStringifyOptions'
> = createSlice(createRemarkStringifyOptions(), 'remarkStringifyOptions')
