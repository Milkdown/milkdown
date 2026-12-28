import type { Ctx } from '@milkdown/ctx'
import type { DiffAction } from '@milkdown/plugin-diff'
import type { EditorState } from '@milkdown/prose/state'
import type { EditorView } from '@milkdown/prose/view'

import {
  createHistoryLock,
  remoteOrigin,
  transactionOriginMeta,
} from '@milkdown/core'
import { diffPluginKey } from '@milkdown/plugin-diff'
import { Plugin } from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import type {
  StreamingAction,
  StreamingConfig,
  StreamingInterruptReason,
  StreamingState,
} from './types'

import { withMeta } from './__internal__/with-meta'
import { performFlush } from './flush'
import { addToUndoStep, endUndoStep } from './history'
import { streamingPluginKey } from './plugin-key'
import { followRemoteChange } from './remote'
import { reviewTarget, startReview } from './review'
import { streamingConfig } from './streaming-config'

/// Pure state reducer for the streaming plugin. Exported for testing.
export function applyStreamingAction(
  state: StreamingState | null,
  action: StreamingAction | undefined
): StreamingState | null {
  if (!state && action?.type !== 'start') return null
  if (!action) return state

  switch (action.type) {
    case 'start':
      return {
        id: action.id ?? null,
        mode: action.mode ?? 'direct',
        buffer: '',
        baseDoc: action.baseDoc,
        active: true,
        lastApplyTime: action.lastApplyTime,
        insertPos: action.insertPos ?? null,
        insertEndPos: action.insertEndPos ?? action.insertPos ?? null,
        baseEndPos: action.insertEndPos ?? action.insertPos ?? null,
      }

    case 'push': {
      if (!state) return null
      return { ...state, buffer: state.buffer + action.token }
    }

    case 'apply': {
      if (!state) return null
      return {
        ...state,
        lastApplyTime: action.lastApplyTime,
        insertEndPos: action.insertEndPos ?? state.insertEndPos,
      }
    }

    case 'end':
    case 'abort':
    case 'interrupt':
      return null

    default:
      return state
  }
}

/// The ProseMirror plugin that manages streaming state and the flush loop.
export const streamingPlugin = $prose((ctx) => {
  const config = ctx.get(streamingConfig.key)
  // The states in which a remote change ended the session.
  const interruptions = new WeakMap<EditorState, StreamingInterruptReason>()

  return new Plugin<StreamingState | null>({
    key: streamingPluginKey,
    state: {
      init: () => null,
      apply(tr, value, oldState, newState) {
        const action = tr.getMeta(streamingPluginKey) as
          | StreamingAction
          | undefined
        if (value && !action && tr.docChanged) {
          const next = followRemoteChange(value, oldState.doc, newState.doc)
          if (!next) interruptions.set(newState, 'conflict')
          return next
        }
        if (value && action?.type === 'interrupt')
          interruptions.set(newState, action.reason)
        // Another transaction can follow before the view of this plugin
        // sees the state, so each later state keeps the reason. The view
        // reports it only when it sees the session end.
        if (!value) {
          const reason = interruptions.get(oldState)
          if (reason) interruptions.set(newState, reason)
        }
        return applyStreamingAction(value, action)
      },
    },
    filterTransaction(tr, editorState) {
      const state = streamingPluginKey.getState(editorState)
      if (!state?.active) return true

      // Allow streaming plugin's own transactions
      if (tr.getMeta(streamingPluginKey)) return true

      // Block user edits during streaming. A remote change goes through,
      // because the shared document already has it.
      if (tr.docChanged)
        return tr.getMeta(transactionOriginMeta) === remoteOrigin

      // A direct stream blocks the start of a diff review. The diff plugin
      // would then block the transaction that ends the stream, and the
      // editor would stay locked. In a review stream, the review is not
      // complete, so all actions of the user on it wait for the end of the
      // stream.
      const diffAction = tr.getMeta(diffPluginKey) as DiffAction | undefined
      if (!diffAction) return true
      return state.mode === 'direct' && diffAction.type !== 'start'
    },
    // A remote change that conflicts ends both a review session and its
    // diff review. The review of a part of the content must not stay: the
    // accept of it deletes the rest of the range.
    appendTransaction(trs, oldState, newState) {
      if (streamingPluginKey.getState(oldState)?.mode !== 'review') return null
      if (!trs.some((tr) => tr.docChanged)) return null
      const reviewing = !!diffPluginKey.getState(newState)?.active
      if (!streamingPluginKey.getState(newState)?.active)
        return reviewing && interruptions.has(newState)
          ? newState.tr.setMeta(diffPluginKey, {
              type: 'clear',
            } satisfies DiffAction)
          : null
      if (reviewing || !diffPluginKey.getState(oldState)?.active) return null
      return newState.tr.setMeta(streamingPluginKey, {
        type: 'interrupt',
        reason: 'conflict',
      } satisfies StreamingAction)
    },
    view(editorView) {
      const controller = createFlushController(ctx, config)
      // The lock of the stream rejects the undo of a collaboration binding
      // too late: the shared document already has it.
      const historyLock = createHistoryLock(
        ctx,
        (state) => !!streamingPluginKey.getState(state)?.active
      )
      historyLock.update(editorView.state)
      return {
        destroy() {
          controller.destroy()
          historyLock.destroy()
        },
        update(view, prevState) {
          historyLock.update(view.state)
          // The commands end the undo step themselves. This is for a
          // session that ends with no command.
          if (
            streamingPluginKey.getState(prevState)?.active &&
            !streamingPluginKey.getState(view.state)?.active
          )
            queueMicrotask(() => endUndoStep(ctx))
          controller.update(view, prevState)
          if (!streamingPluginKey.getState(prevState)?.active) return
          const reason = interruptions.get(view.state)
          if (reason) config.onInterrupted?.(reason)
        },
      }
    },
  })
})

withMeta(streamingPlugin, {
  displayName: 'Prose<streaming>',
  group: 'Streaming',
})

/**
 * Creates the view controller that manages the throttled flush loop.
 * It watches for buffer growth and periodically parses + diffs + applies.
 */
function createFlushController(ctx: Ctx, config: StreamingConfig) {
  let trailingTimer: ReturnType<typeof setTimeout> | null = null
  let lastKnownBufferLen = -1
  let view: EditorView | null = null

  function flush() {
    if (!view) return

    const state = streamingPluginKey.getState(view.state)
    if (!state?.active || state.buffer.length === lastKnownBufferLen) return

    lastKnownBufferLen = state.buffer.length

    if (state.mode === 'review') {
      const target = reviewTarget(ctx, view.state, state)
      if (!target) return
      const tr = startReview(view.state.tr, target).setMeta(
        streamingPluginKey,
        { type: 'apply', lastApplyTime: Date.now() } satisfies StreamingAction
      )
      // The selection does not move with the content of a review, so a
      // scroll to the selection would move away from the content.
      view.dispatch(tr)
      return
    }

    const result = performFlush(ctx, view.state.tr, state)
    if (!result.newDoc) return
    let tr = result.tr

    // Skip dispatch when flush produced no document changes
    if (!tr.docChanged && result.insertEndPos == null) return

    tr = tr
      .setMeta(streamingPluginKey, {
        type: 'apply',
        lastApplyTime: Date.now(),
        insertEndPos: result.insertEndPos,
      } satisfies StreamingAction)
      .setMeta(transactionOriginMeta, 'streaming')

    if (config.scrollFollow) tr = tr.scrollIntoView()

    view.dispatch(addToUndoStep(ctx, tr))
  }

  function scheduleTrailingFlush(delay: number) {
    if (trailingTimer != null) return
    trailingTimer = setTimeout(() => {
      trailingTimer = null
      flush()
    }, delay)
  }

  return {
    update(updatedView: EditorView, prevState: EditorState) {
      view = updatedView

      const state = streamingPluginKey.getState(updatedView.state)
      if (!state?.active) {
        // Streaming ended or aborted, so clear the trailing timer.
        if (trailingTimer != null) {
          clearTimeout(trailingTimer)
          trailingTimer = null
        }
        lastKnownBufferLen = -1
        return
      }

      // Check if buffer has grown since last flush
      if (state.buffer.length !== lastKnownBufferLen) {
        const wait = state.lastApplyTime + config.throttleMs - Date.now()
        // Flush at once only for a new chunk. A collaboration binding does
        // not send a change that a view update makes while the binding
        // applies a remote change.
        const pushed =
          streamingPluginKey.getState(prevState)?.buffer !== state.buffer
        if (pushed && wait <= 0) flush()
        else scheduleTrailingFlush(Math.max(wait, 0))
      }
    },
    destroy() {
      if (trailingTimer != null) {
        clearTimeout(trailingTimer)
        trailingTimer = null
      }
      view = null
    },
  }
}
