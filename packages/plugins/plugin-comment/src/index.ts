import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  addCommentThreadCmd,
  removeCommentThreadCmd,
  replyToCommentThreadCmd,
  resolveCommentThreadCmd,
  setActiveCommentThreadCmd,
} from './comment-commands'
import { commentConfig } from './comment-config'
import { commentPlugin } from './comment-plugin'

export * from './types'
export { commentConfig } from './comment-config'
export { createMemoryCommentStore } from './store'
export { findCommentText, getCommentText } from './anchor'
export { followCommentRange } from './follow'
export {
  commentPlugin,
  commentPluginKey,
  commentThreadsAt,
  getActiveCommentThread,
  getCommentThreads,
} from './comment-plugin'
export type { CommentAction, CommentState } from './comment-plugin'
export {
  addCommentThread,
  addCommentThreadCmd,
  removeCommentThreadCmd,
  replyToCommentThread,
  replyToCommentThreadCmd,
  resolveCommentThreadCmd,
  setActiveCommentThreadCmd,
} from './comment-commands'
export type {
  AddCommentThreadOptions,
  ReplyToCommentThreadOptions,
  ResolveCommentThreadOptions,
} from './comment-commands'

/// The milkdown comment plugin.
export const comment: MilkdownPlugin[] = [
  commentConfig,
  commentPlugin,
  addCommentThreadCmd,
  replyToCommentThreadCmd,
  resolveCommentThreadCmd,
  removeCommentThreadCmd,
  setActiveCommentThreadCmd,
]
