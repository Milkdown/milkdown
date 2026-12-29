import type { Ctx } from '@milkdown/ctx'
import type { DiffAction } from '@milkdown/plugin-diff'
import type { EditorState } from '@milkdown/prose/state'
import type { EditorView } from '@milkdown/prose/view'

import { remoteOrigin, transactionOriginMeta } from '@milkdown/core'
import { diffPluginKey } from '@milkdown/plugin-diff'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import type {
  StreamingAction,
  StreamingConfig,
  StreamingInterruptReason,
  StreamingState,
} from './types'

import { withMeta } from './__internal__/with-meta'
import { performFlush } from './flush'
import { followRemoteChange } from './remote'
import { streamingConfig } from './streaming-config'

/// The plugin key for accessing streaming state.
export const streamingPluginKey = new PluginKey<StreamingState | null>(
  'MILKDOWN_STREAMING'
)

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

      // Block the start of a diff review during streaming. The diff
      // plugin would then block the transaction that ends the stream,
      // and the editor would stay locked. `endStreamingCmd` starts its
      // own review after the end transaction, when streaming is no
      // longer active.
      const diffAction = tr.getMeta(diffPluginKey) as DiffAction | undefined
      if (diffAction?.type === 'start') return false

      return true
    },
    view() {
      const controller = createFlushController(ctx, config)
      return {
        ...controller,
        update(view, prevState) {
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

    view.dispatch(tr)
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
