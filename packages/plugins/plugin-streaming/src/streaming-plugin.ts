import type { Ctx } from '@milkdown/ctx'
import type { DiffAction } from '@milkdown/plugin-diff'
import type { Node, ResolvedPos } from '@milkdown/prose/model'
import type { EditorState } from '@milkdown/prose/state'
import type { EditorView } from '@milkdown/prose/view'

import { diffConfig, diffPluginKey } from '@milkdown/plugin-diff'
import { computeDocDiff } from '@milkdown/prose'
import { keydownHandler } from '@milkdown/prose/keymap'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { ReplaceStep } from '@milkdown/prose/transform'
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
        diffReview: action.diffReview,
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

// An identical paragraph inside a quote cannot replace a top-level one.
function sameContext(a: ResolvedPos, b: ResolvedPos) {
  if (a.depth !== b.depth) return false
  for (let depth = 1; depth <= a.depth; depth++)
    if (!a.node(depth).sameMarkup(b.node(depth))) return false
  return true
}

// A sync can replace the whole document. Compare the actual documents,
// since the step map then marks even an untouched selection as deleted.
function followSelection(
  state: StreamingState,
  before: Node,
  doc: Node
): StreamingState | null {
  const { originalDoc, insertPos: from, insertEndPos: to } = state
  if (!before.sameMarkup(doc)) return null
  const start = before.content.findDiffStart(doc.content)
  if (start == null) return state
  if (from == null || to == null) return null
  const end = before.content.findDiffEnd(doc.content)
  if (!end) return null
  const $from = before.resolve(from)
  const target = $from.parent.isTextblock ? $from.parent : $from.nodeAfter
  if (
    target &&
    !target.isTextblock &&
    end.a >= from &&
    end.a < to &&
    end.b === 0
  ) {
    let oldMatches = 0
    let newMatches = 0
    before.nodesBetween(0, from + target.nodeSize, (node) => {
      if (node.eq(target)) oldMatches++
    })
    doc.nodesBetween(0, target.nodeSize, (node) => {
      if (node.eq(target)) newMatches++
    })
    if (oldMatches !== 1 || newMatches !== 1) return null
  }
  if (
    target &&
    !target.isTextblock &&
    end.a >= from &&
    end.a < to &&
    end.b > 0 &&
    end.b < to
  )
    return null

  // Most edits are on just one side. Only diff a sync that spans the
  // target, and reject ambiguous placements in repeated text.
  let shift = end.b - end.a
  if (Math.min(start, end.a, end.b) >= to) shift = 0
  else if (Math.max(end.a, start, start - shift) > from) {
    if (start > Math.min(end.a, end.b)) return null
    // A diff can pair a deleted paragraph with an identical survivor.
    // Only the changed window can contain competing matches.
    if (target) {
      const offset = $from.parent.isTextblock ? 1 : 0
      const findMatches = (node: Node, limit: number) => {
        const targets: ResolvedPos[] = []
        const contexts: ResolvedPos[] = []
        node.nodesBetween(start, limit, (child, pos) => {
          if (!child.isTextblock) return true
          const resolved = node.resolve(pos + offset)
          contexts.push(resolved)
          if (child.eq(target)) targets.push(resolved)
          return !child.isTextblock
        })
        return { targets, contexts }
      }
      const oldLimit =
        target && !target.isTextblock
          ? Math.max(end.a, from + target.nodeSize)
          : end.a
      const nextLimit =
        target && !target.isTextblock
          ? Math.max(end.b, from + (end.b - end.a) + target.nodeSize)
          : end.b
      const old = findMatches(before, oldLimit)
      const next = findMatches(doc, nextLimit)
      let targetShift = 0
      for (const change of computeDocDiff(before, doc)) {
        if (change.fromA >= from) break
        if (change.toA > from) return null
        targetShift = change.toB - change.toA
      }
      const otherTargets = (positions: ResolvedPos[]) =>
        positions.filter((pos) => !sameContext($from, pos))
      const oldOthers = otherTargets(old.targets)
      const newOthers = otherTargets(next.targets)
      const contextRanks = (contexts: ResolvedPos[]) => {
        const ranks = new Map<ResolvedPos, number>()
        const groups: { context: ResolvedPos; count: number }[] = []
        for (const context of contexts) {
          const group = groups.find((candidate) =>
            sameContext(candidate.context, context)
          )
          if (group) ranks.set(context, group.count++)
          else {
            groups.push({ context, count: 1 })
            ranks.set(context, 0)
          }
        }
        return ranks
      }
      const oldRanks = contextRanks(old.contexts)
      const nextRanks = contextRanks(next.contexts)
      const sameContainer = (a: ResolvedPos, b: ResolvedPos) => {
        if (!sameContext(a, b)) return false
        const nextTarget = from + targetShift
        if (a.pos < $from.pos !== b.pos < nextTarget) return false
        const sameRank = oldRanks.get(a) === nextRanks.get(b)
        const sameContainerNode =
          a.depth > 0 &&
          b.depth > 0 &&
          a.node(a.depth - 1).eq(b.node(b.depth - 1))
        return sameRank || sameContainerNode
      }
      if (!target.isTextblock) {
        if (end.a >= from && end.a < to && end.b > 0 && end.b < to) return null
        if (!old.targets.length || !next.targets.length) return null
      }
      if (
        old.targets.length - oldOthers.length > 1 ||
        next.targets.length - newOthers.length > 1
      )
        return null
      // An edited paragraph in a surviving container is not a competing
      // target. A removed or unwrapped container has no matching context and
      // must still invalidate the stream instead of redirecting it.
      const availableContainers = new Set(next.contexts)
      for (const oldOther of oldOthers) {
        const matches = [...availableContainers].filter((nextContext) =>
          sameContainer(oldOther, nextContext)
        )
        const ranked = matches.filter(
          (match) => oldRanks.get(oldOther) === nextRanks.get(match)
        )
        const candidates = ranked.length ? ranked : matches
        const match = candidates[0]
        if (candidates.length !== 1 || !match) return null
        availableContainers.delete(match)
      }
    }
    shift = 0
    for (const change of computeDocDiff(before, doc)) {
      if (change.fromA >= to) break
      if (change.toA > from) return null
      shift = change.toB - change.toA
    }
  }

  const insertPos = from + shift
  const insertEndPos = to + shift
  if (
    insertPos < 0 ||
    insertEndPos > doc.content.size ||
    !sameContext(before.resolve(from), doc.resolve(insertPos)) ||
    !before.slice(from, to).eq(doc.slice(insertPos, insertEndPos))
  )
    return null

  // A live stream already wrote tokens. Undo just that range in the
  // rollback snapshot, keeping all peer edits even on abort.
  let snapshot = doc
  if (!state.buffered && originalDoc !== before) {
    const oldEnd = to + originalDoc.content.size - before.content.size
    if (oldEnd < from || oldEnd > originalDoc.content.size) return null
    const restore = new ReplaceStep(
      insertPos,
      insertEndPos,
      originalDoc.slice(from, oldEnd)
    )
    const result = restore.apply(doc)
    if (!result.doc) return null
    snapshot = result.doc
  }
  return { ...state, originalDoc: snapshot, insertPos, insertEndPos }
}

/// The ProseMirror plugin that manages streaming state and the flush loop.
export const streamingPlugin = $prose((ctx) => {
  const config = ctx.get(streamingConfig.key)

  const diff = ctx.isInjected(diffConfig.key)
    ? ctx.get(diffConfig.key)
    : undefined
  const conflicts = new WeakSet<EditorState>()
  const streaming = (state: EditorState) =>
    !!streamingPluginKey.getState(state)?.active

  return new Plugin<StreamingState | null>({
    key: streamingPluginKey,
    // Intercept undo before the collaboration keymap changes the shared doc.
    props: diff?.isRemoteTransaction
      ? {
          handleKeyDown: keydownHandler({
            'Mod-z': streaming,
            'Mod-y': streaming,
            'Mod-Shift-z': streaming,
          }),
        }
      : {},
    state: {
      init: () => null,
      apply(tr, value, prev, nextState) {
        if (tr.getMeta('appendedTransaction') && conflicts.has(prev))
          conflicts.add(nextState)
        const action = tr.getMeta(streamingPluginKey) as
          | StreamingAction
          | undefined
        if (value?.active && !action && tr.docChanged) {
          const updated = followSelection(value, tr.before, tr.doc)
          if (!updated) conflicts.add(nextState)
          return updated
        }

        const next = applyStreamingAction(value, action)
        if (
          action?.type === 'start' &&
          next &&
          diff?.isRemoteTransaction &&
          (action.diffReview ?? config.diffReviewOnEnd)
        )
          return { ...next, buffered: true }

        return next
      },
    },
    filterTransaction(tr, editorState) {
      const state = streamingPluginKey.getState(editorState)
      if (!state?.active) return true

      // Allow streaming plugin's own transactions
      if (tr.getMeta(streamingPluginKey)) return true

      if (tr.docChanged) return diff?.isRemoteTransaction?.(tr) ?? false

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
      let sessionVersion = 0
      return {
        update(view, prev) {
          if (!streaming(prev) && streaming(view.state)) sessionVersion++
          controller.update(view)
          if (!conflicts.has(view.state)) return
          const stream = streamingPluginKey.getState(prev)
          if (!stream?.active) return
          // Let all plugin views release the old session before a host
          // callback can start a replacement stream.
          const version = sessionVersion
          queueMicrotask(() => {
            if (
              view.isDestroyed ||
              version !== sessionVersion ||
              streaming(view.state)
            )
              return
            if (!stream.buffered && config.onLiveConflict)
              config.onLiveConflict(stream.originalDoc)
            else diff?.onReviewInvalidated?.('conflict')
          })
        },
        destroy: () => controller.destroy(),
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
      // Never publish unreviewed tokens in the shared document.
      if (!state?.active || state.buffered) {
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
