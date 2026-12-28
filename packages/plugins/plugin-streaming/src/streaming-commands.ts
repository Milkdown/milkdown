import type { Ctx } from '@milkdown/ctx'
import type { DiffAction } from '@milkdown/plugin-diff'
import type { ContentMatch, Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'

import { transactionOriginMeta } from '@milkdown/core'
import { diffPluginKey } from '@milkdown/plugin-diff'
import { $command } from '@milkdown/utils'

import type {
  AbortStreamingOptions,
  EndStreamingOptions,
  PushChunkOptions,
  StartStreamingOptions,
  StreamingAction,
  StreamingState,
} from './types'

import { withMeta } from './__internal__/with-meta'
import { performFlush } from './flush'
import { addToUndoStep, endUndoStep } from './history'
import { streamingPluginKey } from './plugin-key'
import { restoreBaseDoc } from './remote'
import { reviewTarget, startReview } from './review'
import { streamingConfig } from './streaming-config'

/// Whether one or more nodes can go at the child `index` of `doc`,
/// before the children from there on. It follows the content expression
/// of the doc from the match at `index`: each state that some sequence of
/// nodes gives, until one of them takes the children that follow.
function canInsertAt(doc: Node, index: number): boolean {
  const start = doc.contentMatchAt(index)
  const seen = new Set<ContentMatch>()
  const queue: ContentMatch[] = []
  const visit = (match: ContentMatch) => {
    for (let i = 0; i < match.edgeCount; i++) {
      const { next } = match.edge(i)
      if (seen.has(next)) continue
      seen.add(next)
      queue.push(next)
    }
  }
  visit(start)
  for (let match = queue.shift(); match; match = queue.shift()) {
    if (match.matchFragment(doc.content, index)?.validEnd) return true
    visit(match)
  }
  return false
}

/// Move a collapsed insert point between the children of the doc forward
/// past each child that no block can go before, such as a node that must
/// be the first child of the doc. An insert point in a textblock or other
/// node stays as it is.
export function skipLeadingChildren(doc: Node, pos: number): number {
  const $pos = doc.resolve(pos)
  if ($pos.depth !== 0) return pos
  for (let index = $pos.index(); index < doc.childCount; index++) {
    if (canInsertAt(doc, index)) break
    pos += doc.child(index).nodeSize
  }
  return pos
}

/// Whether a command that names the session `id` can act on `session`.
/// A command that names no session acts on each active session.
function isSameSession(session: StreamingState, id: string | undefined) {
  return id == null || session.id === id
}

/// Start a streaming session. The command captures the current doc and
/// locks local editing. Remote changes go on. Pass `{ insertAt: 'cursor' }` or `{ insertAt: <pos> }`
/// for insert-at-cursor mode. Pass `{ mode: 'review' }` to show the content
/// as a diff review and not change the document. The command returns
/// `false` while a diff review is active. Pass `{ id }` to name the session, so the
/// other commands can refuse a call that is for a different session.
export const startStreamingCmd = $command('StartStreaming', (ctx) => {
  return (options?: StartStreamingOptions) => (state, dispatch) => {
    const existing = streamingPluginKey.getState(state)
    if (existing?.active) return false

    const mode = options?.mode ?? ctx.get(streamingConfig.key).mode
    if (mode === 'review') {
      if (!diffPluginKey.get(state)) {
        console.warn(
          '[milkdown/streaming] The review mode needs @milkdown/plugin-diff.'
        )
        return false
      }
    }
    // The lock of the review rejects a direct stream, and a review stream
    // would take the place of the review.
    if (diffPluginKey.getState(state)?.active) return false

    if (dispatch) {
      // A session that a remote change ended can still have its undo step.
      endUndoStep(ctx)
      let insertPos: number | undefined
      let insertEndPos: number | undefined
      if (options?.insertAt != null) {
        if (options.insertAt === 'selection') {
          // Replace-selection mode: use the full selection range.
          insertPos = state.selection.from
          insertEndPos = state.selection.to

          // When the selection is collapsed, apply the same empty-paragraph
          // snap as cursor mode so the behavior is truly identical.
          if (state.selection.empty) {
            const resolved = state.doc.resolve(insertPos)
            if (
              resolved.parent.isTextblock &&
              !resolved.parent.type.spec.code &&
              resolved.parent.content.size === 0 &&
              resolved.depth === 1
            ) {
              insertPos = resolved.before(resolved.depth)
              insertEndPos = resolved.after(resolved.depth)
            }
          }
        } else {
          const rawPos =
            options.insertAt === 'cursor'
              ? state.selection.head
              : options.insertAt
          if (!Number.isFinite(rawPos)) return false
          insertPos = Math.max(
            0,
            Math.min(Math.round(rawPos), state.doc.content.size)
          )

          // A cursor inside a top-level empty textblock, such as the
          // default empty paragraph of a new editor, snaps the range to
          // the whole block, so block-level content replaces it cleanly.
          // Only depth 1 snaps. A nested empty textblock, inside a list
          // item or a blockquote, keeps its original position, where the
          // normal strategy handles it.
          const resolved = state.doc.resolve(insertPos)
          if (
            resolved.parent.isTextblock &&
            !resolved.parent.type.spec.code &&
            resolved.parent.content.size === 0 &&
            resolved.depth === 1
          ) {
            insertPos = resolved.before(resolved.depth)
            insertEndPos = resolved.after(resolved.depth)
          }
        }

        if (insertEndPos == null || insertEndPos === insertPos)
          insertPos = skipLeadingChildren(state.doc, insertPos)
      }

      const tr = state.tr.setMeta(streamingPluginKey, {
        type: 'start',
        id: options?.id,
        mode,
        baseDoc: state.doc,
        insertPos,
        insertEndPos,
        lastApplyTime: Date.now(),
      } satisfies StreamingAction)
      dispatch(tr)
    }
    return true
  }
})

withMeta(startStreamingCmd, {
  displayName: 'Command<startStreaming>',
  group: 'Streaming',
})

/// Push a token chunk to the streaming buffer. Pass `{ chunk, id }`
/// instead of the chunk to push only to the session with that id.
export const pushChunkCmd = $command('PushChunk', () => {
  return (payload?: string | PushChunkOptions) => (state, dispatch) => {
    if (payload == null) return false
    const { chunk: token, id }: PushChunkOptions =
      typeof payload === 'string' ? { chunk: payload } : payload
    if (typeof token !== 'string') return false

    const streamingState = streamingPluginKey.getState(state)
    if (!streamingState?.active) return false
    if (!isSameSession(streamingState, id)) return false

    if (dispatch) {
      const tr = state.tr.setMeta(streamingPluginKey, {
        type: 'push',
        token,
      } satisfies StreamingAction)
      dispatch(tr)
    }
    return true
  }
})

withMeta(pushChunkCmd, {
  displayName: 'Command<pushChunk>',
  group: 'Streaming',
})

/// The transaction that shows the content of a review session, or that
/// removes it.
function finishReview(
  ctx: Ctx,
  state: EditorState,
  session: StreamingState,
  keep: boolean
): Transaction {
  const target = keep ? reviewTarget(ctx, state, session) : null
  if (target) return startReview(state.tr, target)
  if (keep || !diffPluginKey.getState(state)?.active) return state.tr
  return state.tr.setMeta(diffPluginKey, {
    type: 'clear',
  } satisfies DiffAction)
}

/// End the streaming session. It performs a final flush. In the
/// `'review'` mode, the diff review of the content stays, and the user can
/// now accept or reject its changes.
export const endStreamingCmd = $command('EndStreaming', (ctx) => {
  return (options?: EndStreamingOptions) => (state, dispatch) => {
    const session = streamingPluginKey.getState(state)
    if (!session?.active) return false
    if (!isSameSession(session, options?.id)) return false

    if (dispatch) {
      const tr =
        session.mode === 'review'
          ? finishReview(ctx, state, session, true)
          : addToUndoStep(ctx, performFlush(ctx, state.tr, session).tr)
      dispatch(
        tr
          .setMeta(streamingPluginKey, {
            type: 'end',
          } satisfies StreamingAction)
          .setMeta(transactionOriginMeta, 'streaming')
      )
      endUndoStep(ctx)
    }
    return true
  }
})

withMeta(endStreamingCmd, {
  displayName: 'Command<endStreaming>',
  group: 'Streaming',
})

/// Abort the streaming session. Keep the partial content, or put the
/// original content of the range back. In the `'review'` mode, keep a diff
/// review of the partial content, or remove the review.
export const abortStreamingCmd = $command('AbortStreaming', (ctx) => {
  return (options?: AbortStreamingOptions) => (state, dispatch) => {
    const session = streamingPluginKey.getState(state)
    if (!session?.active) return false
    if (!isSameSession(session, options?.id)) return false

    if (dispatch) {
      const keep = options?.keep ?? false
      let tr: Transaction
      if (session.mode === 'review')
        tr = finishReview(ctx, state, session, keep)
      // A final flush applies the latest tokens of the buffer.
      else if (keep)
        tr = addToUndoStep(ctx, performFlush(ctx, state.tr, session).tr)
      else tr = addToUndoStep(ctx, restoreBaseDoc(state.tr, session.baseDoc))

      dispatch(
        tr
          .setMeta(streamingPluginKey, {
            type: 'abort',
          } satisfies StreamingAction)
          .setMeta(transactionOriginMeta, 'streaming')
      )
      endUndoStep(ctx)
    }
    return true
  }
})

withMeta(abortStreamingCmd, {
  displayName: 'Command<abortStreaming>',
  group: 'Streaming',
})
