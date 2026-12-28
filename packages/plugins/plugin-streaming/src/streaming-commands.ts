import type { ContentMatch, Node } from '@milkdown/prose/model'

import { commandsCtx } from '@milkdown/core'
import { startDiffReviewFromDocCmd } from '@milkdown/plugin-diff'
import { Slice } from '@milkdown/prose/model'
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
import { streamingConfig } from './streaming-config'
import { streamingPluginKey } from './streaming-plugin'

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
/// locks editing. Pass `{ insertAt: 'cursor' }` or `{ insertAt: <pos> }`
/// for insert-at-cursor mode. Pass `{ id }` to name the session, so the
/// other commands can refuse a call that is for a different session.
export const startStreamingCmd = $command('StartStreaming', () => {
  return (options?: StartStreamingOptions) => (state, dispatch) => {
    const existing = streamingPluginKey.getState(state)
    if (existing?.active) return false

    if (dispatch) {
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
        diffReview: options?.diffReview,
        originalDoc: state.doc,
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

/// End the streaming session. Performs a final flush and optionally
/// hands off to diff review mode.
export const endStreamingCmd = $command('EndStreaming', (ctx) => {
  return (options?: EndStreamingOptions) => (state, dispatch) => {
    const streamingState = streamingPluginKey.getState(state)
    if (!streamingState?.active) return false
    if (!isSameSession(streamingState, options?.id)) return false

    if (dispatch) {
      const config = ctx.get(streamingConfig.key)
      const diffReview =
        options?.diffReview ??
        streamingState.diffReview ??
        config.diffReviewOnEnd

      const result = performFlush(ctx, state.tr, streamingState)
      const end = { type: 'end' } satisfies StreamingAction
      const tr = result.tr.setMeta(streamingPluginKey, end)

      if (diffReview && result.newDoc) {
        const finalDoc = tr.doc
        // A buffered proposal never entered the shared document.
        if (streamingState.buffered) {
          dispatch(state.tr.setMeta(streamingPluginKey, end))
        } else {
          dispatch(
            tr.replace(
              0,
              tr.doc.content.size,
              new Slice(streamingState.originalDoc.content, 0, 0)
            )
          )
        }

        // Start diff review via public command (separate transaction).
        // Always use startDiffReviewFromDocCmd to avoid the serialize→parse
        // round-trip which can produce heading ID mismatches and other
        // attribute differences.
        try {
          const commands = ctx.get(commandsCtx)
          commands.call(startDiffReviewFromDocCmd.key, finalDoc)
        } catch (e) {
          console.warn('[milkdown/streaming] diff review handoff skipped:', e)
        }
        return true
      }

      dispatch(tr)
    }
    return true
  }
})

withMeta(endStreamingCmd, {
  displayName: 'Command<endStreaming>',
  group: 'Streaming',
})

/// Abort the streaming session. Optionally keep partial content or
/// restore the original document.
export const abortStreamingCmd = $command('AbortStreaming', (ctx) => {
  return (options?: AbortStreamingOptions) => (state, dispatch) => {
    const streamingState = streamingPluginKey.getState(state)
    if (!streamingState?.active) return false
    if (!isSameSession(streamingState, options?.id)) return false

    if (dispatch) {
      const keep = options?.keep ?? false
      let tr = state.tr

      if (keep) {
        // Final flush to ensure latest buffered tokens are applied
        const result = performFlush(ctx, tr, streamingState)
        tr = result.tr
      } else if (!streamingState.buffered) {
        // Restore original document (both insert and replace modes).
        tr = tr.replace(
          0,
          state.doc.content.size,
          new Slice(streamingState.originalDoc.content, 0, 0)
        )
      }

      tr = tr.setMeta(streamingPluginKey, {
        type: 'abort',
      } satisfies StreamingAction)

      dispatch(tr)
    }
    return true
  }
})

withMeta(abortStreamingCmd, {
  displayName: 'Command<abortStreaming>',
  group: 'Streaming',
})
