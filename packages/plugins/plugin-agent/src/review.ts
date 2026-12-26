import type { Node } from '@milkdown/prose/model'
import type { EditorState } from '@milkdown/prose/state'

import { diffPluginKey } from '@milkdown/plugin-diff'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { $ctx, $prose } from '@milkdown/utils'

import type { DroppedHunk, Hunk, HunkBounds, RefBlock } from './pending'
import type { ReadRecord } from './tools/context'
import type {
  AgentPendingChange,
  AgentReviewedChange,
  AgentReviewResult,
} from './types'

import { withMeta } from './__internal__/with-meta'
import { summarize } from './pending'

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

/// What ended the last diff review: a command of the diff plugin
/// (`resolved`) or another change of the document (`interrupted`). Each
/// command or change of a review gives a new object, so that a session
/// can see that a review ended while it started its review.
type ReviewCause = { readonly end: AgentReviewResult['end'] } | null

const watchKey = new PluginKey<ReviewCause>('MILKDOWN_AGENT_WATCH')

/// The plugin that tells the active session about each update of the
/// view, also when the view gets a new state with `updateState`, and
/// records what ended a diff review. It reads the state and the meta of
/// the diff plugin. It does not add the diff plugin, and it does not
/// change the configuration of the diff plugin.
///
/// During a review, a transaction with the meta of the diff plugin is a
/// command of the review. A change of the document without this meta,
/// such as a remote change, is not.
export const agentWatchPlugin = $prose((ctx) => {
  const notify = (state: EditorState) => {
    if (!ctx.isInjected(agentWatchCtx.key)) return
    ctx.get(agentWatchCtx.key)?.(state)
  }
  return new Plugin<ReviewCause>({
    key: watchKey,
    state: {
      init: () => null,
      apply: (tr, value, oldState) => {
        if (!isReviewActive(oldState)) return value
        if (tr.getMeta(diffPluginKey)) return { end: 'resolved' }
        return tr.docChanged ? { end: 'interrupted' } : value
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

/// The record of the last command or change of a review in `state`. A
/// new record means that a review got a command or a change.
export function reviewRecord(state: EditorState): unknown {
  return watchKey.getState(state)
}

/// A diff review that a session started.
export interface ReviewTrack {
  /// The hunks of the review, in document order.
  readonly hunks: readonly Hunk[]
  /// The place of each hunk.
  readonly bounds: ReadonlyMap<Hunk, HunkBounds>
  /// The blocks that the review proposes at the place of each hunk: the
  /// blocks of the target of the review. Without an entry, the blocks of
  /// the hunk.
  readonly places: ReadonlyMap<Hunk, readonly Node[]>
}

/// Find what a review did with each hunk. `blocks` are the blocks of
/// the editor after the review. The place of a hunk is between the
/// blocks of the editor around it, which the review does not change.
/// The function compares the blocks at this place with the blocks that
/// the review proposed there and with the blocks that the hunk replaces,
/// with `shown`: the signature of the diff plugin. Thus it sees what the
/// review showed. Empty text blocks at the end of the document do not
/// count, because a plugin can add one.
///
/// It also updates `reads`: a read record of a block of a hunk that the
/// review accepted moves to the block at the same place in the editor,
/// when that block has the same `signature` as the block that the agent
/// read. The function deletes each read record of a pending block,
/// because no pending block is left.
export function reviewResult(
  track: ReviewTrack,
  blocks: readonly RefBlock[],
  signature: (node: Node) => string,
  shown: (node: Node) => string,
  end: AgentReviewResult['end'],
  reads: Map<string, ReadRecord>
): AgentReviewResult {
  const index = new Map(blocks.map((block, i) => [block.ref, i]))
  const moves: [string, ReadRecord][] = []
  const pending = summarize(track.hunks)

  const changes = track.hunks.map((hunk, i): AgentReviewedChange => {
    const change = pending[i]!
    const bounds = track.bounds.get(hunk) ?? { prev: null, next: null }
    const start = bounds.prev === null ? 0 : (index.get(bounds.prev) ?? -2) + 1
    const stop =
      bounds.next === null ? blocks.length : (index.get(bounds.next) ?? -1)
    if (start < 0 || stop < start) return reviewed(change, 'unknown', [])

    const place = blocks.slice(start, stop)
    const matches = (list: readonly Node[]) =>
      list.length <= place.length &&
      list.every((node, k) => shown(node) === shown(place[k]!.node)) &&
      place
        .slice(list.length)
        .every(
          (block) =>
            bounds.next === null &&
            block.node.isTextblock &&
            block.node.content.size === 0
        )

    const proposed =
      track.places.get(hunk) ?? hunk.blocks.map((block) => block.node)
    if (matches(proposed)) {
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
