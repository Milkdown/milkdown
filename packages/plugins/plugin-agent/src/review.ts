import type { DiffAction } from '@milkdown/plugin-diff'
import type { Node } from '@milkdown/prose/model'
import type { EditorState } from '@milkdown/prose/state'

import { diffPluginKey, isPlaceholderBlock } from '@milkdown/plugin-diff'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { $ctx, $prose } from '@milkdown/utils'

import type { DroppedHunk, Hunk, HunkBounds, RefBlock } from './pending'
import type { ReadRecord } from './tools/context'
import type {
  AgentPendingChange,
  BlockRefEntry,
  AgentReviewedChange,
  AgentReviewResult,
} from './types'

import { withMeta } from './__internal__/with-meta'
import { alignTo, rangesOf, summarize } from './pending'

/// The function that the active session sets to see each update of the
/// editor view. It is not part of the public API.
export type AgentWatch = (state: EditorState) => void

/// The context that holds the watch function of the active session, or
/// `null`. It is not part of the public API.
export const agentWatchCtx = $ctx<AgentWatch | null, 'agentWatch'>(
  null,
  'agentWatch'
)

withMeta(agentWatchCtx, {
  displayName: 'Ctx<agentWatch>',
  group: 'Agent',
})

/// The record of the watch plugin. `end` is what ended the last diff
/// review: a command of the diff plugin (`resolved`), or another change
/// of the document or a new review (`interrupted`). `starts` counts the
/// starts of a diff review, so that a session can see that a new
/// review took the place of its review.
interface WatchRecord {
  readonly end: AgentReviewResult['end'] | null
  readonly starts: number
  /// The number of commands and changes of a review, so that a session
  /// can see that a review got one while the session started its review.
  readonly changes: number
}

const watchKey = new PluginKey<WatchRecord>('MILKDOWN_AGENT_WATCH')

/// The plugin that tells the active session about each update of the
/// view, also when the view gets a new state with `updateState`, and
/// records what ended a diff review. It reads the state and the meta of
/// the diff plugin. It does not add the diff plugin, and it does not
/// change the configuration of the diff plugin.
///
/// During a review, a transaction with the meta of the diff plugin is a
/// command of the review. A change of the document without this meta,
/// such as a remote change, is not. A `start` action of the diff plugin
/// during a review starts a new review in its place, which ends the
/// review before it with `interrupted`.
export const agentWatchPlugin = $prose((ctx) => {
  const notify = (state: EditorState) => {
    if (!ctx.isInjected(agentWatchCtx.key)) return
    ctx.get(agentWatchCtx.key)?.(state)
  }
  return new Plugin<WatchRecord>({
    key: watchKey,
    state: {
      init: () => ({ end: null, starts: 0, changes: 0 }),
      apply: (tr, value, oldState) => {
        // The new state can lack the state of the diff plugin here, so
        // each start counts, also one that finds no change.
        const action = tr.getMeta(diffPluginKey) as DiffAction | undefined
        const started = action?.type === 'start'
        const starts = started ? value.starts + 1 : value.starts
        if (!isReviewActive(oldState))
          return starts === value.starts ? value : { ...value, starts }
        const changes = value.changes + 1
        if (started) return { end: 'interrupted', starts, changes }
        if (action) return { end: 'resolved', starts, changes }
        return tr.docChanged ? { end: 'interrupted', starts, changes } : value
      },
    },
    view: (view) => {
      notify(view.state)
      return { update: (next) => notify(next.state) }
    },
  })
})

withMeta(agentWatchPlugin, {
  displayName: 'Prose<agentWatch>',
  group: 'Agent',
})

/// `true` when a diff review is active in `state`.
export function isReviewActive(state: EditorState): boolean {
  return !!diffPluginKey.getState(state)?.active
}

/// What ended the last diff review of `state`. A state without a record,
/// for example a new state from `replaceAll(markdown, true)`, means that
/// the review ended without a command of the diff plugin.
export function reviewEnd(state: EditorState): AgentReviewResult['end'] {
  return watchKey.getState(state)?.end ?? 'interrupted'
}

/// The number of starts of a diff review in the history of `state`,
/// or `-1` for a state without a record, for example a new state from
/// `replaceAll(markdown, true)`.
export function reviewStarts(state: EditorState): number {
  return watchKey.getState(state)?.starts ?? -1
}

/// The number of commands and changes of a review in the history of
/// `state`, or `-1` for a state without a record.
export function reviewChanges(state: EditorState): number {
  return watchKey.getState(state)?.changes ?? -1
}

/// A diff review that a session started.
export interface ReviewTrack {
  /// The hunks of the review, in document order.
  readonly hunks: readonly Hunk[]
  /// The place of each hunk: the blocks of the editor around it.
  readonly bounds: ReadonlyMap<Hunk, HunkBounds>
  /// The document of the editor when the review started.
  readonly before: Node
  /// The refs of the blocks of `before`.
  readonly refs: ReadonlySet<string>
  /// The target of the review.
  readonly target: Node
  /// One entry for each block of `target`: the entry of the block of the
  /// working document that it comes from, or a new ref. A block of the
  /// editor around a hunk has its ref. See `alignTo`.
  readonly entries: readonly BlockRefEntry[]
  /// The value of `reviewStarts` after the start of the review. Another
  /// value means that a new review took its place.
  readonly start: number
}

/// The signatures of the blocks of `doc`, without the placeholders at
/// the end, which a plugin can add and which the review does not show.
/// See `isPlaceholderBlock` of the diff plugin.
function bodyOf(doc: Node, shown: (node: Node) => string): string {
  const keys = doc.children.map(shown)
  let end = doc.childCount
  while (end > 0 && isPlaceholderBlock(doc, doc.child(end - 1))) end--
  return keys.slice(0, end).join('\n')
}

/// Find what a review did with each hunk. `doc` is the document of the
/// editor after the review, and `blocks` its blocks.
///
/// The function compares with `shown`, the signature of the diff plugin,
/// so it sees what the review showed. When `doc` is the target of the
/// review, each change is `accepted`. When `doc` is the document from
/// before the review, each change is `rejected`. Placeholders at the
/// end, such as an empty paragraph, do not count, because a plugin can
/// add one (see `isPlaceholderBlock`). Else the function
/// finds the place of each hunk in `doc`: it aligns the blocks of `doc`
/// to the blocks of the target with `alignTo`, and takes the blocks
/// between the blocks of the editor around the hunk. Thus it does not
/// depend on the node objects or on the refs that the editor gives. The
/// result is `unknown` when a block of the editor around the hunk is not
/// in the editor now, unless `doc` is the target. At the edges of a
/// place, a block that was not in the editor before the
/// review and is not in the target, such as a block that a remote peer
/// inserted, does not count. The blocks at the place are then compared
/// with the blocks of the target and with the blocks that the hunk
/// replaces.
///
/// It also updates `reads`: a read record of a block of a hunk that the
/// review accepted moves to the block at the same place in the editor,
/// when that block has the same `signature` as the block that the agent
/// read. The function deletes each read record of a pending block,
/// because no pending block is left.
export function reviewResult(
  track: ReviewTrack,
  doc: Node,
  blocks: readonly RefBlock[],
  signature: (node: Node) => string,
  shown: (node: Node) => string,
  end: AgentReviewResult['end'],
  reads: Map<string, ReadRecord>
): AgentReviewResult {
  const moves: [string, ReadRecord][] = []
  const pending = summarize(track.hunks)
  const body = bodyOf(doc, shown)
  const all = body === bodyOf(track.target, shown)
  const none = !all && body === bodyOf(track.before, shown)
  const aligned = alignTo(
    track.target.children,
    track.entries,
    doc.children,
    shown
  )
  const ranges = rangesOf(aligned, track.hunks, track.bounds)
  const proposedRanges = rangesOf(track.entries, track.hunks, track.bounds)
  const fromTarget = new Set(track.entries.map((entry) => entry.ref))
  const foreign = (k: number) =>
    !fromTarget.has(aligned[k]!.ref) && !track.refs.has(blocks[k]!.ref)
  const present = new Set(blocks.map((block) => block.ref))

  const changes = track.hunks.map((hunk, i): AgentReviewedChange => {
    const change = pending[i]!
    if (none) {
      const refs = hunk.replaces
        .map((block) => block.ref)
        .filter((ref) => present.has(ref))
      return reviewed(change, 'rejected', refs)
    }
    const range = ranges.get(hunk)
    const at = proposedRanges.get(hunk)
    // A block of the editor around the hunk must still be in the editor,
    // with its ref.
    const { prev, next } = track.bounds.get(hunk) ?? { prev: null, next: null }
    const gone = [prev, next].some((ref) => ref !== null && !present.has(ref))
    if (!range || !at || gone)
      return reviewed(change, all ? 'accepted' : 'unknown', [])
    let [start, stop] = range
    while (start < stop && foreign(start)) start++
    while (stop > start && foreign(stop - 1)) stop--
    const place = blocks.slice(start, stop)
    const last = stop === blocks.length
    const matches = (list: readonly Node[]) =>
      list.length <= place.length &&
      list.every((node, k) => shown(node) === shown(place[k]!.node)) &&
      place
        .slice(list.length)
        .every((block) => last && isPlaceholderBlock(doc, block.node))

    const proposed = track.target.children.slice(at[0], at[1])
    if (all || matches(proposed)) {
      hunk.blocks.forEach((block, k) => {
        const read = reads.get(block.ref)
        const target = place[k]
        if (
          target &&
          k < proposed.length &&
          read?.rev === block.rev &&
          signature(block.node) === signature(target.node)
        )
          moves.push([target.ref, { ...read, rev: target.rev }])
      })
      const refs = place.slice(0, proposed.length).map((b) => b.ref)
      return reviewed(change, 'accepted', refs)
    }
    if (matches(hunk.replaces.map((block) => block.node))) {
      const refs = place.slice(0, hunk.replaces.length).map((b) => b.ref)
      return reviewed(change, 'rejected', refs)
    }
    return reviewed(
      change,
      'partial',
      place.map((b) => b.ref)
    )
  })

  for (const [ref, read] of reads) if (read.rev < 0) reads.delete(ref)
  for (const [ref, read] of moves) reads.set(ref, read)
  return Object.freeze({ end, changes: Object.freeze(changes) })
}

function reviewed(
  change: AgentPendingChange,
  status: AgentReviewedChange['status'],
  refs: readonly string[]
): AgentReviewedChange {
  return Object.freeze({ ...change, status, refs: Object.freeze([...refs]) })
}

/// A list of refs for a message, such as `b3, b4 and b5`.
function refList(refs: readonly string[]): string {
  if (refs.length <= 1) return refs.join('')
  return `${refs.slice(0, -1).join(', ')} and ${refs[refs.length - 1]}`
}

/// `block b3`, or `blocks b3 to b5`.
function span(refs: readonly string[]): string {
  return refs.length === 1
    ? `block ${refs[0]}`
    : `blocks ${refs[0]} to ${refs[refs.length - 1]}`
}

/// Tell what a change of the agent did, such as `your change of block
/// b3`.
function describeChange(change: AgentPendingChange): string {
  const { after, replaces, blocks } = change
  if (replaces.length === 0) {
    const count = `${blocks.length} block${blocks.length === 1 ? '' : 's'}`
    return `your insert of ${count} (${refList(blocks)}) ${after === null ? 'at the start of the document' : `after block ${after}`}`
  }
  if (blocks.length === 0) return `your deletion of ${span(replaces)}`
  return `your change of ${span(replaces)}`
}

/// The refs of the blocks of `changes` that are not blocks of the editor.
function newRefs(changes: readonly AgentPendingChange[]): string[] {
  return changes.flatMap(({ replaces, blocks }) =>
    blocks.filter((ref) => !replaces.includes(ref))
  )
}

/// Make a short text from the result of a review, for the next message
/// to the model. The text says which changes of the agent the user
/// accepted and which not, and gives the refs of the blocks at the
/// place of each change.
///
/// ```ts
/// session.on('review', (result) => {
///   nextMessageNotes.push(formatReviewResult(result))
/// })
/// ```
export function formatReviewResult(result: AgentReviewResult): string {
  const { changes } = result
  const count = (status: AgentReviewedChange['status']) =>
    changes.filter((change) => change.status === status).length
  const accepted = count('accepted')
  const unknown = count('unknown')
  const lines = [
    result.end === 'resolved'
      ? `The user reviewed your changes and accepted ${accepted} of ${changes.length}.`
      : `The review of your changes ended before the user finished it, because the document changed in another way, for example by another person or by a new document. ${accepted} of ${changes.length} changes are in the document as you wrote them.`,
  ]
  for (const change of changes) {
    const what = describeChange(change)
    const now =
      change.refs.length > 0
        ? ` The blocks there are now ${refList(change.refs)}.`
        : ''
    if (change.status === 'accepted') lines.push(`- Accepted: ${what}.${now}`)
    else if (change.status === 'rejected')
      lines.push(`- Rejected: ${what}. The document did not change there.`)
    else if (change.status === 'partial')
      lines.push(
        `- Not as you wrote it: ${what}. The blocks there are not your version and not the earlier version. Read them again before you change them.${now}`
      )
    else
      lines.push(
        `- Not known: ${what}. The place of this change is no longer in the document, so its result is not known.`
      )
  }
  if (unknown > 0)
    lines.push(
      'Read the document again before you change it. Call get_outline or read_document.'
    )
  else if (newRefs(changes).length > 0)
    lines.push(
      'The refs of the blocks that you inserted are no longer valid. Use the refs above, or call get_outline or read_document.'
    )
  return lines.join('\n')
}

/// The status lines that tell the agent about its changes that a change
/// of another person dropped. `discarded` is `true` when the host
/// dropped all changes with `discard`.
export function droppedText(
  dropped: readonly DroppedHunk[],
  discarded: boolean
): string {
  if (discarded)
    return 'All of your earlier changes were discarded, so the document does not have them now. Read the blocks again before you change them.'
  const changes = summarize(dropped.map(({ hunk }) => hunk))
  const lines = dropped.map(({ reason }, i) => {
    const what = describeChange(changes[i]!)
    if (reason.kind === 'cancelled') {
      const text = `${what} was not applied, because together with your other changes it does not change the document. The document is as before.`
      return text.charAt(0).toUpperCase() + text.slice(1)
    }
    if (reason.kind === 'hidden') {
      const text = `${what} was not applied, because the review does not show it: it changes only how the Markdown is written, for example the marker of a list, or an empty block at the end of the document. The document did not change there.`
      return text.charAt(0).toUpperCase() + text.slice(1)
    }
    const why =
      reason.kind === 'changed'
        ? `someone else changed block ${reason.ref}`
        : reason.kind === 'deleted'
          ? `someone else deleted block ${reason.ref}`
          : reason.kind === 'moved'
            ? 'someone else added or moved blocks inside its range'
            : 'the document would have no valid content'
    const text = `${what} was dropped, because ${why}.`
    return text.charAt(0).toUpperCase() + text.slice(1)
  })
  const refs = newRefs(changes)
  if (refs.length > 0)
    lines.push(
      `The ${refs.length === 1 ? `ref ${refs[0]} is` : `refs ${refList(refs)} are`} no longer valid.`
    )
  lines.push(
    'The document now has the current content of these blocks. Read them again before you change them.'
  )
  return lines.join('\n')
}
