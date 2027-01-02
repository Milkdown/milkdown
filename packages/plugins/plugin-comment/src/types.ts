import type { EditorState } from '@milkdown/prose/state'

/// The person or the agent that wrote a comment.
export interface CommentAuthor {
  /// The ID of the author in the app of the host.
  id: string
  /// The name that a user interface shows.
  name: string
  /// `'agent'` for a comment of an AI agent. The default is `'user'`.
  kind?: 'user' | 'agent'
}

/// One comment of a thread.
export interface Comment {
  /// The ID of the comment. It is unique in its thread.
  id: string
  /// The author of the comment.
  author: CommentAuthor
  /// The text of the comment, as Markdown.
  body: string
  /// The time of the comment, in milliseconds since the epoch.
  createdAt: number
  /// The time of the last edit of the text, when there was one.
  editedAt?: number
}

/// The text of an anchor, with the text around it. The plugin uses it to
/// find the anchor again when its position is not known, for example
/// after the document was loaded again or replaced.
///
/// In these texts, a line break is between two blocks, and the character
/// U+FFFC is in the place of each node with no text, such as an image.
export interface CommentQuote {
  /// The text of the anchor.
  exact: string
  /// The text right before the anchor.
  prefix: string
  /// The text right after the anchor.
  suffix: string
}

/// The place of a thread in the document, as the store keeps it. Each
/// field is a JSON value.
///
/// The anchor is not in the document. Thus a comment does not change the
/// document or its Markdown, and a user can add one in a read-only
/// editor and during a review of changes.
export interface CommentAnchor {
  /// `'text'` for a range of content. `'node'` for one node, such as an
  /// image.
  type: 'text' | 'node'
  /// The name of the node type, for the type `'node'`.
  node?: string
  /// The position of the start of the anchor at the time of the write.
  /// When the document still has the text of `quote` there, the plugin
  /// uses this position. Else it is a hint for the search.
  from: number
  /// The position of the end of the anchor at the time of the write.
  to: number
  /// The text of the anchor. See `CommentQuote`.
  quote: CommentQuote
  /// The range of the anchor as `commentConfig.rangeCodec` wrote it, when
  /// the editor has a codec. See `CommentRangeCodec`.
  stable?: Record<string, unknown>
}

/// A thread of comments on one place of the document.
export interface CommentThread {
  /// The ID of the thread.
  id: string
  /// The place of the thread.
  anchor: CommentAnchor
  /// `true` when the discussion is closed.
  resolved: boolean
  /// The comments, from the first one to the last one.
  comments: readonly Comment[]
  /// The time of the thread, in milliseconds since the epoch.
  createdAt: number
}

/// The store of the threads. The host gives it in `commentConfig`, and
/// owns where the threads are kept and who can see them. See
/// `createMemoryCommentStore` for a store in memory.
///
/// Each method is synchronous. A store with a server applies a change to
/// its own data at once, calls the listeners, and sends the change
/// later.
///
/// A method that gets the ID of a thread or of a comment that the store
/// does not have does nothing.
export interface CommentStore {
  /// The threads of the store. The list is a snapshot: the store never
  /// changes a list or a thread that it returned. After a change, it
  /// returns a new list.
  list: () => readonly CommentThread[]
  /// Call `listener` after each change of the threads. Returns a function
  /// that removes the listener.
  ///
  /// The plugin dispatches a transaction in the listener. Thus a store
  /// in a shared document must not call the listeners while the editor
  /// takes a change of the content of that document: a collaboration
  /// binding can then write the old content of the editor back. Call
  /// them after it, for example in a microtask.
  subscribe: (listener: () => void) => () => void
  /// Add a thread.
  createThread: (thread: CommentThread) => void
  /// Remove a thread with its comments.
  removeThread: (id: string) => void
  /// Close a thread, or open it again.
  setResolved: (id: string, resolved: boolean) => void
  /// Add a comment at the end of a thread.
  addComment: (threadId: string, comment: Comment) => void
  /// Change the text of a comment.
  updateComment: (
    threadId: string,
    commentId: string,
    body: string,
    editedAt: number
  ) => void
  /// Remove a comment from a thread. The thread stays, also with no
  /// comments.
  removeComment: (threadId: string, commentId: string) => void
  /// Replace the anchor of a thread. The plugin calls it after a change
  /// of the user moves the anchor or changes its text.
  updateAnchor: (id: string, anchor: CommentAnchor) => void
}

/// A range of the document.
export interface CommentRange {
  /// The position of the start.
  from: number
  /// The position of the end.
  to: number
}

/// Writes a range of the document as a value that stays correct when
/// other people change the document, and reads it back. Give one in
/// `commentConfig.rangeCodec` for an editor that is connected to a
/// shared document.
///
/// With a codec, the anchor of the store is the only source of the place
/// of a thread for each peer:
///
/// - After a change of a peer, and after a change of the anchor in the
///   store, an editor reads the range from the value of the anchor. Two
///   editors with the same document and the same anchor thus have the
///   same range.
/// - After a change of its own user, an editor knows the new range from
///   the steps of the change. When the value of the anchor gives another
///   range, the editor writes a new anchor, and each editor takes it.
///   An editor does not write when a range only moves.
///
/// Without a codec, each editor follows the changes of the peers with a
/// comparison of documents, and two editors can have different ranges.
export interface CommentRangeCodec {
  /// Write `range` of the document of `state`. The value must be a JSON
  /// object. Return `undefined` when the editor cannot write it now, for
  /// example because it is not connected to a shared document.
  encode: (
    state: EditorState,
    range: CommentRange
  ) => Record<string, unknown> | undefined
  /// Read a value of `encode`, also one of another client, as a range
  /// of the shared document that `state` is connected to. A range with
  /// `from` equal to `to` means that the document does not have the
  /// content now. Return `null` when the editor cannot read the value.
  /// The result must depend only on the shared document and the value.
  decode: (
    state: EditorState,
    value: Record<string, unknown>
  ) => CommentRange | null
  /// Whether the editor of `state` is connected to the shared document
  /// now. While it is `false`, the changes of the user do not go to the
  /// shared document, so the plugin does not use the codec and does not
  /// write the anchors of the threads that these changes move or
  /// detach. Without this function, the codec is always ready.
  isReady?: (state: EditorState) => boolean
}

/// A thread with its place in the current document.
export interface CommentThreadView {
  /// The thread, as the store has it.
  thread: CommentThread
  /// The range of the thread in the document, or `null` for a thread
  /// that is detached: the document does not have its content, for
  /// example because a user deleted it.
  range: CommentRange | null
}

/// The configuration of the comment plugin.
export interface CommentConfig {
  /// The store of the threads. The plugin reads it when the editor
  /// starts. A later change of this field has no effect. The default is
  /// a store in memory that only this editor has.
  store: CommentStore
  /// The author of the comments that the commands add. The commands read
  /// it at each call.
  author: CommentAuthor
  /// Make the ID of a new thread or comment. The default uses
  /// `crypto.randomUUID`.
  createId: () => string
  /// `true` to mark the range of a resolved thread in the document. The
  /// default is `false`. The plugin reads it when the editor starts.
  showResolved: boolean
  /// The time in milliseconds that the plugin waits after a change of
  /// the user before it writes the new anchors to the store. The default
  /// is 500. The plugin reads it when the editor starts.
  anchorUpdateDelay: number
  /// A codec for the ranges of a shared document. See
  /// `CommentRangeCodec`. The plugin reads it when the editor starts.
  rangeCodec?: CommentRangeCodec
  /// The plugin calls it after a change of the user detached a thread:
  /// the document does not have the content of the thread now. The host
  /// can resolve or remove the thread there. Without it, the thread
  /// stays open.
  ///
  /// The call comes in a microtask, and not when the thread is attached
  /// again before that. It does not come for a change from a shared
  /// document, so only the editor of the user who made the change gets
  /// it. An undo can attach the thread again later. The plugin reads
  /// this value when the editor starts.
  onDetach?: (thread: CommentThread) => void
}
