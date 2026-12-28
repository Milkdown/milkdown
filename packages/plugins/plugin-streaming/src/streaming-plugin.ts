import type { Ctx } from '@milkdown/ctx'
import type { DiffAction } from '@milkdown/plugin-diff'
import type { Node } from '@milkdown/prose/model'
import type { EditorView } from '@milkdown/prose/view'

import { diffConfig, diffPluginKey } from '@milkdown/plugin-diff'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import type { StreamingAction, StreamingConfig, StreamingState } from './types'

import { withMeta } from './__internal__/with-meta'
import { performFlush } from './flush'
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
        originalDoc: action.originalDoc,
        active: true,
        lastApplyTime: action.lastApplyTime,
        insertPos: action.insertPos ?? null,
        insertEndPos: action.insertEndPos ?? action.insertPos ?? null,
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

// A sync can replace the whole document. Its step map cannot tell
// which side of the selection changed. Stop on overlap or ambiguity.
function followSelection(
  state: StreamingState,
  doc: Node
): StreamingState | null {
  const { originalDoc: base, insertPos: from, insertEndPos: to } = state
  if (base.eq(doc)) return state
  if (from == null || to == null || !base.sameMarkup(doc)) return null

  const start = base.content.findDiffStart(doc.content)
  const end = base.content.findDiffEnd(doc.content)
  if (start == null || !end || start > Math.min(end.a, end.b)) return null
  if (start >= to) return { ...state, originalDoc: doc }
  if (end.a > from) return null

  const delta = end.b - end.a
  return {
    ...state,
    originalDoc: doc,
    insertPos: from + delta,
    insertEndPos: to + delta,
  }
}

/// The ProseMirror plugin that manages streaming state and the flush loop.
export const streamingPlugin = $prose((ctx) => {
  const config = ctx.get(streamingConfig.key)

  const isRemote =
    config.diffReviewOnEnd && ctx.isInjected(diffConfig.key)
      ? ctx.get(diffConfig.key).isRemoteTransaction
      : undefined

  return new Plugin<StreamingState | null>({
    key: streamingPluginKey,
    state: {
      init: () => null,
      apply(tr, value) {
        const action = tr.getMeta(streamingPluginKey) as
          | StreamingAction
          | undefined
        if (value?.buffered && !action && tr.docChanged)
          return followSelection(value, tr.doc)

        const next = applyStreamingAction(value, action)
        if (isRemote && next && action?.type === 'start')
          return { ...next, buffered: true }

        return next
      },
    },
    filterTransaction(tr, editorState) {
      const state = streamingPluginKey.getState(editorState)
      if (!state?.active) return true

      // Allow streaming plugin's own transactions
      if (tr.getMeta(streamingPluginKey)) return true

      if (tr.docChanged) return isRemote?.(tr) ?? false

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
      // A flush into the shared document would publish unreviewed tokens.
      if (isRemote) return {}
      return createFlushController(ctx, config)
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

    tr = tr.setMeta(streamingPluginKey, {
      type: 'apply',
      lastApplyTime: Date.now(),
      insertEndPos: result.insertEndPos,
    } satisfies StreamingAction)

    if (config.scrollFollow) tr = tr.scrollIntoView()

    view.dispatch(tr)
  }

  function scheduleTrailingFlush() {
    if (trailingTimer != null) clearTimeout(trailingTimer)
    trailingTimer = setTimeout(flush, config.throttleMs)
  }

  return {
    update(updatedView: EditorView) {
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
        const elapsed = Date.now() - state.lastApplyTime
        if (elapsed >= config.throttleMs) {
          flush()
        } else {
          scheduleTrailingFlush()
        }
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
