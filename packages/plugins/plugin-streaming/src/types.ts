import type { Node, ResolvedPos } from '@milkdown/prose/model'

/// How a stream changes the document.
///
/// - `'direct'`: each flush changes the document.
/// - `'review'`: the stream does not change the document. It shows its
///   content as a diff review, which grows with each flush. The document
///   changes when the user accepts a change after the stream. This mode
///   needs `@milkdown/plugin-diff`.
export type StreamingMode = 'direct' | 'review'

/// The streaming plugin state.
export interface StreamingState {
  /// The id of the session, as given to `startStreamingCmd`
  /// (null = the session has no id).
  id: string | null
  /// How the session changes the document.
  mode: StreamingMode
  /// The full accumulated markdown buffer.
  buffer: string
  /// The document without the content of the session. It is the document
  /// at the start of the session, with the remote changes outside the
  /// range of the session after that. An abort goes back to it.
  baseDoc: Node
  /// The end of the original content of the range in `baseDoc` (null =
  /// replace-whole-doc mode).
  baseEndPos: number | null
  /// Whether streaming is actively receiving tokens.
  active: boolean
  /// Timestamp of last apply cycle (for throttle tracking).
  lastApplyTime: number
  /// The start of the range of the session in the current doc (null =
  /// replace-whole-doc mode). A remote change moves it.
  insertPos: number | null
  /// The end of the range of the session in the current doc. A remote
  /// change moves it, and in the `'direct'` mode a flush moves it too. In
  /// the `'review'` mode, the range has the original content.
  insertEndPos: number | null
}

/// Strategy for inserting streamed content at a given cursor position.
export type InsertStrategy =
  /// Insert buffer as plain text. `preserveNewlines` controls whether
  /// newlines are kept (code blocks) or collapsed to spaces (table cells).
  | { type: 'plain-text'; preserveNewlines?: boolean }
  /// First line merges as text into the current block; remaining lines
  /// are parsed as markdown and inserted as blocks after the enclosing
  /// top-level ancestor. Works for paragraphs, headings, list items,
  /// blockquotes, etc.
  | { type: 'split-block' }
  /// Parse the entire buffer as markdown and insert as top-level blocks.
  /// Used when the cursor is between blocks (depth 0).
  | { type: 'block' }

/// A resolver that determines the insert strategy based on the cursor position.
/// Return an `InsertStrategy` to control how streamed content is inserted.
export type InsertStrategyResolver = (resolved: ResolvedPos) => InsertStrategy

/// Configuration options for the streaming plugin.
export interface StreamingConfig {
  /// Throttle interval for parse+diff+apply in ms (default: 100).
  throttleMs: number
  /// Auto-scroll to follow streaming content (default: true). In the
  /// `'review'` mode, the user interface of the review must scroll. Crepe
  /// does it.
  scrollFollow: boolean
  /// How a stream changes the document (default: `'direct'`).
  /// `startStreamingCmd` can set another mode for one session.
  mode: StreamingMode
  /// Map of node type names to attribute keys to ignore when diffing
  /// during streaming flush. By default this is the marker of a list:
  /// `{ bullet_list: ['marker'], ordered_list: ['delimiter'] }`.
  ignoreAttrs?: Record<string, string[]>
  /// Custom resolver for determining how streamed content is inserted
  /// based on cursor position. When not set, uses `defaultInsertStrategy`.
  insertStrategy?: InsertStrategyResolver
  /// Called when a remote change ends the session, because the change
  /// conflicts with it. The session is not active any more. In the
  /// `'direct'` mode, the content that is already in the document stays. In
  /// the `'review'` mode, the diff review of the session ends too.
  onInterrupted?: (reason: StreamingInterruptReason) => void
}

/// Why a session ended with no command. `'conflict'`: a remote change
/// crossed an edge of the range of the session. In the `'review'` mode,
/// also a remote change in the range, and a change that ended the diff
/// review of the session.
export type StreamingInterruptReason = 'conflict'

/// Options for starting a streaming session.
export interface StartStreamingOptions {
  /// Insert at cursor position, replace the current selection, or insert
  /// at a specific position instead of replacing the whole document.
  /// - `'cursor'`: resolves to current `selection.head` (insert point).
  /// - `'selection'`: resolves to `selection.from`/`selection.to`,
  ///   replacing the selected range. When the selection is collapsed
  ///   this behaves identically to `'cursor'`.
  /// - `number`: absolute position in the document.
  ///
  /// A collapsed insert point between the children of the doc moves
  /// forward past each child that no block can go before, such as a node
  /// that must be the first child of the doc. `insertAt: 0` in a document
  /// that starts with a frontmatter thus inserts after the frontmatter.
  insertAt?: 'cursor' | 'selection' | number
  /// How this session changes the document. The default is the `mode` of
  /// `streamingConfig`.
  mode?: StreamingMode
  /// An id for the session. Give the same id to `pushChunkCmd`,
  /// `endStreamingCmd` and `abortStreamingCmd`, and each of them then
  /// does nothing when a different session is active. This stops a
  /// producer of an old session that continues to run after a new
  /// session starts. The caller makes the id, and each session must get
  /// a different one.
  id?: string
}

/// A chunk for `pushChunkCmd`, with the id of its session.
export interface PushChunkOptions {
  /// The token chunk to add to the streaming buffer.
  chunk: string
  /// The id of the session that the chunk is for. When set, the command
  /// does nothing unless the active session has this id.
  id?: string
}

/// Options for ending a streaming session.
export interface EndStreamingOptions {
  /// The id of the session to end. When set, the command does nothing
  /// unless the active session has this id.
  id?: string
}

/// Options for aborting a streaming session.
export interface AbortStreamingOptions {
  /// The id of the session to abort. When set, the command does nothing
  /// unless the active session has this id.
  id?: string
  /// If true, keep the partial content. In the `'review'` mode, this is a
  /// diff review of the partial content. If false, put the content that
  /// the range of the session had at the start back. Remote changes
  /// outside the range stay. Defaults to false.
  keep?: boolean
}

/// Actions that can be dispatched to the streaming plugin.
export type StreamingAction =
  | {
      type: 'start'
      id?: string
      mode?: StreamingMode
      baseDoc: Node
      insertPos?: number
      insertEndPos?: number
      lastApplyTime: number
    }
  | { type: 'push'; token: string }
  | { type: 'apply'; lastApplyTime: number; insertEndPos?: number }
  | { type: 'end' }
  | { type: 'abort' }
  | { type: 'interrupt'; reason: StreamingInterruptReason }
