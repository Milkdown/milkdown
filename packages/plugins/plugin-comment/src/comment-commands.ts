import type { Ctx } from '@milkdown/ctx'
import type { EditorState } from '@milkdown/prose/state'

import { editorViewCtx } from '@milkdown/core'
import { $command } from '@milkdown/utils'

import type { CommentAction } from './comment-plugin'
import type {
  Comment,
  CommentAuthor,
  CommentRange,
  CommentThread,
} from './types'

import { withMeta } from './__internal__/with-meta'
import { createAnchor } from './anchor'
import { commentConfig } from './comment-config'
import { commentPluginKey } from './comment-plugin'

/// The options of `addCommentThread`.
export interface AddCommentThreadOptions {
  /// The text of the first comment, as Markdown. It must have text.
  body: string
  /// The range of the thread. The default is the selection of the
  /// editor. A range that is exactly one node with no text, such as an
  /// image, makes a thread on that node.
  range?: CommentRange
  /// The author of the comment. The default is `commentConfig.author`.
  author?: CommentAuthor
}

/// The options of `replyToCommentThread`.
export interface ReplyToCommentThreadOptions {
  /// The ID of the thread.
  thread: string
  /// The text of the comment, as Markdown. It must have text.
  body: string
  /// The author of the comment. The default is `commentConfig.author`.
  author?: CommentAuthor
}

/// The options of `resolveCommentThreadCmd`.
export interface ResolveCommentThreadOptions {
  /// The ID of the thread.
  thread: string
  /// `false` to open the thread again. The default is `true`.
  resolved?: boolean
}

function findThread(ctx: Ctx, id: string): CommentThread | undefined {
  const { store } = ctx.get(commentConfig.key)
  return store.list().find((thread) => thread.id === id)
}

function createComment(
  ctx: Ctx,
  body: string,
  author: CommentAuthor | undefined
): Comment {
  const config = ctx.get(commentConfig.key)
  return {
    id: config.createId(),
    author: author ?? config.author,
    body,
    createdAt: Date.now(),
  }
}

/// Make the thread for `options` in the document of `state`. Returns
/// `null` when the comment has no text, or the range has no content.
function buildThread(
  ctx: Ctx,
  state: EditorState,
  options: AddCommentThreadOptions
): CommentThread | null {
  if (!options.body.trim()) return null
  const { from, to } = options.range ?? state.selection
  const created = createAnchor(state.doc, { from, to })
  if (!created) return null
  const stable = ctx
    .get(commentConfig.key)
    .rangeCodec?.encode(state, { from, to })
  const anchor = stable === undefined ? created : { ...created, stable }
  const comment = createComment(ctx, options.body, options.author)
  return {
    id: ctx.get(commentConfig.key).createId(),
    anchor,
    resolved: false,
    comments: [comment],
    createdAt: comment.createdAt,
  }
}

/// Add a thread with one comment to the store, on a range of the
/// document of the editor. Returns the thread, or `null` when the
/// comment has no text or the range has no content, such as an empty
/// selection.
///
/// It does not change the document. Thus it also works in a read-only
/// editor and during a review of changes.
///
/// ```typescript
/// const thread = editor.action((ctx) =>
///   addCommentThread(ctx, { body: 'Is this number correct?' })
/// )
/// ```
export function addCommentThread(
  ctx: Ctx,
  options: AddCommentThreadOptions
): CommentThread | null {
  const { state } = ctx.get(editorViewCtx)
  const thread = buildThread(ctx, state, options)
  if (thread) ctx.get(commentConfig.key).store.createThread(thread)
  return thread
}

/// Add a comment at the end of a thread. Returns the comment, or `null`
/// when the comment has no text or the store does not have the thread.
export function replyToCommentThread(
  ctx: Ctx,
  options: ReplyToCommentThreadOptions
): Comment | null {
  if (!options.body.trim() || !findThread(ctx, options.thread)) return null
  const comment = createComment(ctx, options.body, options.author)
  ctx.get(commentConfig.key).store.addComment(options.thread, comment)
  return comment
}

/// Add a thread on the selection, or on the range of the options. See
/// `addCommentThread`. The command returns `false` when it adds no
/// thread.
export const addCommentThreadCmd = $command(
  'AddCommentThread',
  (ctx) => (options?: AddCommentThreadOptions) => (state, dispatch) => {
    if (!options) return false
    const thread = buildThread(ctx, state, options)
    if (!thread) return false
    if (dispatch) ctx.get(commentConfig.key).store.createThread(thread)
    return true
  }
)

withMeta(addCommentThreadCmd, {
  displayName: 'Command<addCommentThread>',
  group: 'Comment',
})

/// Add a comment at the end of a thread. See `replyToCommentThread`.
export const replyToCommentThreadCmd = $command(
  'ReplyToCommentThread',
  (ctx) => (options?: ReplyToCommentThreadOptions) => (_, dispatch) => {
    if (!options?.body.trim() || !findThread(ctx, options.thread)) return false
    if (dispatch) replyToCommentThread(ctx, options)
    return true
  }
)

withMeta(replyToCommentThreadCmd, {
  displayName: 'Command<replyToCommentThread>',
  group: 'Comment',
})

/// Close a thread, or open it again with `resolved: false`. The command
/// returns `false` when the store does not have the thread.
export const resolveCommentThreadCmd = $command(
  'ResolveCommentThread',
  (ctx) => (options?: ResolveCommentThreadOptions) => (_, dispatch) => {
    if (!options || !findThread(ctx, options.thread)) return false
    if (dispatch)
      ctx
        .get(commentConfig.key)
        .store.setResolved(options.thread, options.resolved ?? true)
    return true
  }
)

withMeta(resolveCommentThreadCmd, {
  displayName: 'Command<resolveCommentThread>',
  group: 'Comment',
})

/// Remove the thread with the given ID, with its comments. The command
/// returns `false` when the store does not have the thread.
export const removeCommentThreadCmd = $command(
  'RemoveCommentThread',
  (ctx) => (id?: string) => (_, dispatch) => {
    if (id == null || !findThread(ctx, id)) return false
    if (dispatch) ctx.get(commentConfig.key).store.removeThread(id)
    return true
  }
)

withMeta(removeCommentThreadCmd, {
  displayName: 'Command<removeCommentThread>',
  group: 'Comment',
})

/// Set the active thread to the thread with the given ID. With no ID,
/// or with `null`, no thread is active. The range of the active thread
/// has the class `milkdown-comment-active`. The command returns `false`
/// when the editor does not follow a thread with this ID.
export const setActiveCommentThreadCmd = $command(
  'SetActiveCommentThread',
  (_ctx) =>
    (id: string | null = null) =>
    (state, dispatch) => {
      const value = commentPluginKey.getState(state)
      if (!value || (id != null && !value.items.has(id))) return false
      const action: CommentAction = { type: 'activate', id }
      dispatch?.(state.tr.setMeta(commentPluginKey, action))
      return true
    }
)

withMeta(setActiveCommentThreadCmd, {
  displayName: 'Command<setActiveCommentThread>',
  group: 'Comment',
})
