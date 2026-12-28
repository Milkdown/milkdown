import type { Node, ResolvedPos } from '@milkdown/prose/model'

/// The streaming plugin state.
export interface StreamingState {
  /// The id of the session, as given to `startStreamingCmd`
  /// (null = the session has no id).
  id: string | null
  /// The full accumulated markdown buffer.
  buffer: string
  /// The document before streaming, with any remote edits applied.
  originalDoc: Node
  /// The review override requested at the start of this session.
  diffReview?: boolean
  /// True when tokens stay local until the end of the stream.
  buffered?: boolean
  /// Whether streaming is actively receiving tokens.
  active: boolean
  /// Timestamp of last apply cycle (for throttle tracking).
  lastApplyTime: number
  /// Insert position in originalDoc (null = replace-whole-doc mode).
  insertPos: number | null
  /// End position of inserted content after last flush (for tracking).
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
  /// Auto-scroll to follow streaming content (default: true).
  scrollFollow: boolean
  /// Enter diff review mode after streaming ends (default: false).
  /// With `diffConfig.isRemoteTransaction`, buffer tokens locally until
  /// the stream ends. Follow remote edits outside the selected range.
  /// A conflict ends the stream and discards any unflushed tokens.
  /// Its notification is deferred until the view updates and skipped if
  /// another stream has started in the meantime.
  diffReviewOnEnd: boolean
  /// A live conflict leaves flushed output and the peer edit in place.
  /// The stream has ended. Use the pre-stream document (including earlier
  /// peer edits) for manual recovery only: it excludes the conflicting edit.
  /// Falls back to diffConfig.onReviewInvalidated when omitted.
  onLiveConflict?: (originalDoc: Node) => void
  /// Map of node type names to attribute keys to ignore when diffing
  /// during streaming flush. By default these are the id of a heading and
  /// the marker of a list: `{ heading: ['id'], bullet_list: ['marker'],
  /// ordered_list: ['delimiter'] }`.
  ignoreAttrs?: Record<string, string[]>
  /// Custom resolver for determining how streamed content is inserted
  /// based on cursor position. When not set, uses `defaultInsertStrategy`.
  insertStrategy?: InsertStrategyResolver
}

/// Options for starting a streaming session.
export interface StartStreamingOptions {
  /// Override diffReviewOnEnd for this session. Tokens stay private only
  /// when review is requested at start and diffConfig.isRemoteTransaction
  /// is configured. Otherwise the stream updates the document live.
  diffReview?: boolean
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
  /// Override the review decision at the end. This cannot hide tokens
  /// already flushed by a stream started without review.
  diffReview?: boolean
}

/// Options for aborting a streaming session.
export interface AbortStreamingOptions {
  /// The id of the session to abort. When set, the command does nothing
  /// unless the active session has this id.
  id?: string
  /// If true, keep the partial content. If false, restore the original
  /// doc. Defaults to false.
  keep?: boolean
}

/// Actions that can be dispatched to the streaming plugin.
export type StreamingAction =
  | {
      type: 'start'
      diffReview?: boolean
      id?: string
      originalDoc: Node
      insertPos?: number
      insertEndPos?: number
      lastApplyTime: number
    }
  | { type: 'push'; token: string }
  | { type: 'apply'; lastApplyTime: number; insertEndPos?: number }
  | { type: 'end' }
  | { type: 'abort' }
