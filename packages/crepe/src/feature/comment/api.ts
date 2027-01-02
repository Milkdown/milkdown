import type { Ctx } from '@milkdown/kit/ctx'

import { $ctx } from '@milkdown/kit/utils'

import { withMeta } from '../../utils'

/// The handle to the comment popover.
export interface CommentPopoverAPI {
  /// Open the popover to write the first comment of a new thread on the
  /// range from `from` to `to`. It does nothing for a range with no
  /// content.
  compose: (from: number, to: number) => void
  /// Open the popover of the thread with the ID `thread`. It does
  /// nothing for a thread that is detached or not in the editor.
  open: (thread: string) => void
  /// Close the popover.
  close: () => void
}

/// Holds the handle to the comment popover. The popover view installs
/// the real functions on mount. Until then each function does nothing.
/// Read it with `useCommentPopoverAPI`.
export const commentPopoverAPI = $ctx<CommentPopoverAPI, 'commentPopoverAPI'>(
  { compose: () => {}, open: () => {}, close: () => {} },
  'commentPopoverAPI'
)

withMeta(commentPopoverAPI, {
  displayName: 'Ctx<commentPopoverAPI>',
  group: 'Comment',
})

/// Get the handle to the comment popover, for example to open it from
/// your own button or from a list of threads beside the editor.
///
/// Throws if the comment feature is disabled, so gate the call on
/// `useCrepeFeatures(ctx).get().includes(CrepeFeature.Comment)`.
///
/// ```ts
/// import { useCommentPopoverAPI } from '@milkdown/crepe/feature/comment'
/// crepe.editor.action((ctx) => {
///   const { from, to } = ctx.get(editorViewCtx).state.selection
///   useCommentPopoverAPI(ctx).compose(from, to)
/// })
/// ```
export function useCommentPopoverAPI(ctx: Ctx) {
  // The string form keeps the slice out of more than one bundle entry.
  return ctx.get<CommentPopoverAPI, 'commentPopoverAPI'>('commentPopoverAPI')
}
