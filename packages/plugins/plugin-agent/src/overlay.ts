import type { Ctx } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'
import type { Transaction } from '@milkdown/prose/state'

import { commandsCtx, editorViewCtx } from '@milkdown/core'
import {
  computeAcceptedDoc,
  diffConfig,
  diffPluginKey,
  startDiffReviewFromDocCmd,
} from '@milkdown/plugin-diff'
import { createNodeSignature } from '@milkdown/prose'
import { Fragment } from '@milkdown/prose/model'
import { EditorState, Selection, TextSelection } from '@milkdown/prose/state'
import { StepMap } from '@milkdown/prose/transform'

import type { DroppedHunk, Hunk, RefBlock } from './pending'
import type { AgentWatch, ReviewTrack } from './review'
import type { ReadRecord } from './tools/context'
import type {
  AgentCommitResult,
  AgentPendingChange,
  AgentReviewResult,
  AgentSessionEvents,
  AgentToolResult,
} from './types'

import { fail } from './__internal__/result'
import { createWorkingRefPlugin, getRefAllocator } from './block-refs'
import {
  alignTo,
  buildWorking,
  classifyHunks,
  deriveHunks,
  rebaseHunks,
  summarize,
} from './pending'
import {
  droppedText,
  isReviewActive,
  reviewEnd,
  reviewChanges,
  reviewResult,
  reviewStarts,
} from './review'
import { getBlocks } from './tools/context'

/// The listeners of the events of a session.
export type Listeners = {
  [E in keyof AgentSessionEvents]: Set<(value: AgentSessionEvents[E]) => void>
}

/// What a session gives to its overlay.
interface OverlayOptions {
  readonly signature: (node: Node) => string
  /// The read records of the session. The overlay updates them when a
  /// review ends.
  readonly reads: Map<string, ReadRecord>
  readonly listeners: Listeners
}

/// The part of a session in the `'review'` mode that keeps the pending
/// changes and the working document. It is not part of the public API.
export interface Overlay {
  /// The working state: the working document, its block refs, and the
  /// selection of the user mapped to it.
  readonly getState: () => EditorState
  /// Make a change of the agent a pending change. `tr` must start from
  /// the document of `getState`.
  readonly dispatch: (tr: Transaction) => boolean
  /// The `editor_locked` result while a diff review is active.
  readonly locked: (tool: string) => AgentToolResult | undefined
  /// The text about dropped changes that the agent did not see yet, once.
  readonly takeNotice: () => string | undefined
  /// The pending changes. It has no side effect.
  readonly pending: () => readonly AgentPendingChange[]
  /// `true` while the review that `commit` started is active, also
  /// during the dispatch that starts it. It has no side effect.
  readonly reviewing: () => boolean
  readonly commit: () => AgentCommitResult
  readonly discard: () => void
  /// Called after each update of the editor view.
  readonly watch: AgentWatch
  readonly dispose: () => void
}

/// Make the overlay of a session in the `'review'` mode. Throws when the
/// editor does not have the diff plugin.
export function createOverlay(ctx: Ctx, options: OverlayOptions): Overlay {
  const { signature, reads, listeners } = options
  const live = () => ctx.get(editorViewCtx).state
  const first = live()
  if (
    !ctx.isInjected(diffConfig.key) ||
    !diffPluginKey.get(first) ||
    !hasStartCommand(ctx)
  )
    throw new Error(
      "The 'review' mode of createAgentSession needs the diff plugin in the editor. Use `diff` of @milkdown/kit/plugin/diff or @milkdown/plugin-diff."
    )
  // The signature of the diff plugin. The review result compares the
  // blocks with it, so that it sees what the review showed.
  const shown = createNodeSignature(ctx.get(diffConfig.key).ignoreAttrs)
  const allocate = getRefAllocator(first)
  if (!allocate)
    throw new Error(
      'The editor does not have the block reference plugin. Use the agent plugin in the editor.'
    )
  // A pending block gets a negative rev, which no block of the editor
  // has. Thus a read record of a pending block never matches a block of
  // the editor, for example after a change of another person drops the
  // pending change.
  let lastRev = 0
  const pendingRev = () => --lastRev

  // The blocks of the editor that the hunks and the working document
  // are for.
  let base: { doc: Node; blocks: readonly RefBlock[] } = {
    doc: first.doc,
    blocks: getBlocks(first),
  }
  let hunks: readonly Hunk[] = []
  let working = first
  let map = StepMap.empty
  // The selection of the editor that the working state has.
  let mapped: Selection | null = null
  let dropped: DroppedHunk[] = []
  let discarded = false
  let review: ReviewTrack | null = null
  // While `commit` runs the command that starts the review, the value of
  // `reviewStarts` for that start. Else `null`.
  let starting: number | null = null
  let emitted = '[]'
  let closed = false
  // The events that wait for the next microtask.
  let changeQueued = false
  let reviewQueue: AgentReviewResult[] = []
  let flushQueued = false

  const rebuild = (next: readonly Hunk[]) => {
    let kept = next
    let invalid: DroppedHunk[] = []
    let built = buildWorking(base.doc, base.blocks, next)
    if (!built) {
      invalid = next.map((hunk) => ({
        hunk,
        reason: { kind: 'invalid' as const },
      }))
      kept = []
      // The blocks of the editor are valid content, so this build does
      // not fail. Without a build, keep the document of the editor.
      built = buildWorking(base.doc, base.blocks, []) ?? {
        nodes: base.blocks.map((block) => block.node),
        entries: base.blocks,
        map: StepMap.empty,
        bounds: new Map(),
      }
    }
    const state = EditorState.create({
      doc: base.doc.copy(Fragment.fromArray([...built.nodes])),
      plugins: [
        createWorkingRefPlugin({
          entries: built.entries,
          allocate,
          signature,
          pendingRev,
        }),
      ],
    })
    // Change the state of the overlay only after all steps that can
    // throw, so that the hunks always match the working document.
    hunks = kept
    dropped.push(...invalid)
    working = state
    map = built.map
    mapped = null
  }
  rebuild([])

  const pending = () => summarize(hunks)

  // Call each listener. An error of one listener does not stop the
  // others, and does not go to the code that changed the session.
  // `newer` tells that a listener changed the value, so that an event
  // with the newer value waits. Then the other listeners get only the
  // newer event.
  const send = <T>(
    set: Set<(value: T) => void>,
    value: T,
    newer: () => boolean = () => false
  ) => {
    for (const listener of set) {
      if (closed || newer()) return
      try {
        listener(value)
      } catch (error) {
        console.error(
          '[Milkdown]: A listener of the agent session threw.',
          error
        )
      }
    }
  }

  // Send the queued events. A `change` event has the value of this time.
  const flush = () => {
    flushQueued = false
    if (closed) return
    const results = reviewQueue
    reviewQueue = []
    for (const result of results) send(listeners.review, result)
    if (!changeQueued) return
    changeQueued = false
    const list = pending()
    const key = JSON.stringify(list)
    if (key === emitted) return
    emitted = key
    // A listener can change the editor without a change of the value,
    // for example with an edit of another block. Then the other
    // listeners get this event, and the next flush sends nothing.
    send(
      listeners.change,
      list,
      () => changeQueued && JSON.stringify(pending()) !== key
    )
  }

  // The session never calls a listener in the call stack of a tool, a
  // dispatch or a command. Thus a listener can call each method of the
  // session, and an error of a listener cannot break a write.
  const schedule = () => {
    if (flushQueued) return
    flushQueued = true
    queueMicrotask(flush)
  }
  const emitChange = () => {
    changeQueued = true
    schedule()
  }

  // `true` while the review that `commit` started is in the editor: the
  // diff plugin did not end it, and no new review took its place.
  const ownReview = (state: EditorState) =>
    !!review && isReviewActive(state) && reviewStarts(state) === review.start

  // End the review that `commit` started, when the diff plugin ended it
  // or a new review took its place.
  const finishReview = () => {
    const state = live()
    if (!review || ownReview(state)) return
    const track = review
    review = null
    const blocks = getBlocks(state)
    // A review that is active now, or a later start, is not the review of
    // the session: another review took its place. Its end is not the end
    // of the review of the session.
    const end =
      isReviewActive(state) || reviewStarts(state) !== track.start
        ? 'interrupted'
        : reviewEnd(state)
    const result = reviewResult(
      track,
      state.doc,
      blocks,
      signature,
      shown,
      end,
      reads
    )
    base = { doc: state.doc, blocks }
    rebuild([])
    reviewQueue.push(result)
    schedule()
  }

  // Make the hunks and the working document current for the document of
  // the editor.
  const sync = () => {
    if (closed) return
    finishReview()
    const state = live()
    if (state.doc === base.doc) return
    const blocks = getBlocks(state)
    const rebased = rebaseHunks(hunks, base.blocks, blocks)
    dropped.push(...rebased.dropped)
    base = { doc: state.doc, blocks }
    rebuild(rebased.hunks)
    emitChange()
  }

  return {
    getState: () => {
      sync()
      const { selection } = live()
      if (selection !== mapped) {
        const tr = working.tr.setSelection(project(selection, working.doc, map))
        working = working.apply(tr)
        mapped = selection
      }
      return working
    },
    dispatch: (tr) => {
      if (isReviewActive(live())) return false
      // `apply` throws a `RangeError` for a transaction that does not
      // start from the working document.
      const next = working.apply(tr)
      rebuild(deriveHunks(base.blocks, getBlocks(next), signature))
      emitChange()
      return true
    },
    locked: (tool) => {
      sync()
      if (!isReviewActive(live())) return undefined
      return fail(
        'editor_locked',
        `${tool} did not run. The user reviews changes in the editor now, and no tool can run until the review ends. Do not try again now. Stop, and tell the user that the editor is locked.`
      )
    },
    takeNotice: () => {
      if (!discarded && dropped.length === 0) return undefined
      const text = droppedText(dropped, discarded)
      dropped = []
      discarded = false
      return text
    },
    pending,
    reviewing: () => {
      if (closed) return false
      const state = live()
      // During the start, the review that the start of `commit` counts.
      if (starting !== null)
        return isReviewActive(state) && reviewStarts(state) === starting
      return ownReview(state)
    },
    commit: () => {
      sync()
      if (review || isReviewActive(live())) return { status: 'busy' }
      if (hunks.length === 0) return { status: 'empty' }
      // An accept of the review changes the document, and the agent
      // does not change the document of a read-only editor. Thus the
      // review starts only when the editor is editable again.
      if (!ctx.get(editorViewCtx).editable) return { status: 'locked' }

      // One hunk for each gap between kept blocks, so that each hunk has
      // its own place after the review.
      rebuild(deriveHunks(base.blocks, getBlocks(working), signature))
      // The target is the document after an accept of each change that
      // the review shows. Thus no accept can apply a change that the
      // review does not show. The diff tells which hunks it shows.
      const config = ctx.get(diffConfig.key)
      const classified = classifyHunks(
        base.doc,
        base.blocks,
        hunks,
        (proposed) => computeAcceptedDoc(base.doc, proposed, config),
        shown
      )
      // The working document is valid content, so this does not happen.
      if (!classified) return { status: 'locked' }
      const { shown: shownList, target, working: proposed } = classified
      const hidden = [
        ...classified.hidden.map((hunk) => ({
          hunk,
          reason: { kind: 'hidden' as const },
        })),
        ...classified.cancelled.map((hunk) => ({
          hunk,
          reason: { kind: 'cancelled' as const },
        })),
      ]
      const track: Omit<ReviewTrack, 'start'> = {
        hunks: shownList,
        bounds: proposed.bounds,
        before: base.doc,
        refs: new Set(base.blocks.map((block) => block.ref)),
        target,
        entries: alignTo(
          proposed.nodes,
          proposed.entries,
          target.children,
          shown
        ),
      }
      const before = live()
      if (shownList.length > 0) {
        let failure: { error: unknown } | undefined
        // A plugin view sees the start of the review inside this call,
        // before `review` is set. It can also end the review, or start
        // another review in its place. The session looks at the editor
        // after the call. The start of `commit` is the next start.
        const start = reviewStarts(before) + 1
        starting = start
        try {
          ctx.get(commandsCtx).call(startDiffReviewFromDocCmd.key, target)
        } catch (error) {
          failure = { error }
        } finally {
          starting = null
        }
        const after = live()
        // The editor applied the start of the session, and its review
        // is active, or got a command or a change during the call: a
        // plugin view ended it or started another review in its place.
        const started =
          reviewStarts(after) >= start &&
          ((isReviewActive(after) && reviewStarts(after) === start) ||
            reviewChanges(after) > reviewChanges(before))
        if (!started && failure) throw failure.error
        if (started) {
          review = { ...track, start }
          rebuild([])
          dropped.push(...hidden)
          // A review that a plugin view ended or replaced during the
          // start ends here, with its result.
          finishReview()
          emitChange()
          // A plugin view can throw after the review started. The review
          // is in the editor, so the session keeps it, as `dispatch` of
          // a host tool keeps a change.
          if (failure)
            console.error(
              '[Milkdown]: The diff review of the agent session started, but an error occurred after the start.',
              failure.error
            )
          return { status: 'review', changes: summarize(shownList) }
        }
        // Another review is active, but not the review of the session.
        if (isReviewActive(after)) return { status: 'busy' }
        // The editor did not apply the transaction. The diff plugin
        // always starts a review of a target that shows a change, unless
        // `diffConfig` changed after the editor started. In both cases
        // the pending changes stay.
        return { status: 'locked' }
      }
      // The review shows none of the pending changes. Such pending
      // changes would never start one.
      dropped.push(...hidden)
      rebuild([])
      emitChange()
      return { status: 'empty' }
    },
    discard: () => {
      sync()
      if (hunks.length === 0) return
      dropped = []
      discarded = true
      rebuild([])
      emitChange()
    },
    watch: (state) => {
      // `commit` looks at the editor after the start of the review.
      if (closed || starting !== null) return
      if (review) finishReview()
      else if (hunks.length > 0 && state.doc !== base.doc) sync()
    },
    dispose: () => {
      closed = true
      hunks = []
      review = null
      dropped = []
      reviewQueue = []
    },
  }
}

/// `true` when the editor has the command that starts a diff review.
function hasStartCommand(ctx: Ctx): boolean {
  try {
    ctx.get(commandsCtx).get(startDiffReviewFromDocCmd.key)
    return true
  } catch {
    return false
  }
}

/// Map the selection of the user to the working document. A position in
/// a block that a pending change replaces goes to the edge of the new
/// blocks, so that a selection in such a block covers the new blocks.
function project(selection: Selection, doc: Node, map: StepMap): Selection {
  if (selection instanceof TextSelection) {
    if (selection.empty) {
      const $pos = doc.resolve(map.map(selection.head, -1))
      return TextSelection.between($pos, $pos)
    }
    const forward = selection.anchor <= selection.head
    const anchor = map.map(selection.anchor, forward ? -1 : 1)
    const head = map.map(selection.head, forward ? 1 : -1)
    return TextSelection.between(doc.resolve(anchor), doc.resolve(head))
  }
  try {
    return selection.map(doc, map)
  } catch {
    return Selection.atStart(doc)
  }
}
