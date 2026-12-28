import type { Change } from '@milkdown/prose/changeset'
import type { Node } from '@milkdown/prose/model'
import type { Transaction } from '@milkdown/prose/state'

/// The diff plugin state.
export interface DiffState {
  /** Changes when the review starts, when the doc changes, and after a sync moves the review. A reject does not change it. */
  version?: number
  /** The target (new) document that we're diffing toward */
  newDoc: Node
  /** Current changes between current doc and newDoc (recomputed on doc change) */
  changes: readonly Change[]
  /** The rejected ranges. The range of newDoc (fromB..toB) is stable,
   *  because newDoc never changes. The range of the current doc
   *  (fromA..toA) tells if a deletion is rejected, because a deletion has
   *  an empty range in newDoc. The plugin maps that range through each
   *  change of the doc. See `isChangeRejected`. */
  rejectedRanges: RejectedRange[]
  /** The pending changes, grouped into the units that a review accepts
   *  or rejects as one. The plugin groups them again after each change
   *  of the doc and after each reject. Without it, each pending change is
   *  a unit. See `getPendingUnits`. */
  units?: readonly DiffUnit[]
  /** Whether the diff review is currently active */
  active: boolean
}

/// Configuration options for the diff plugin.
export interface DiffConfig {
  /** Allow selected transactions through the review lock. The default of
   *  `diffConfig` allows the transactions whose `transactionOriginMeta` is
   *  `remoteOrigin`. Without a function, the lock blocks all document
   *  changes that are not from the review. With a function, the plugin
   *  also intercepts the undo and redo keys during a review. */
  isRemoteTransaction?: (tr: Transaction) => boolean
  /** Called after a remote edit interrupts a review in the editor view. */
  onReviewInvalidated?: (reason: 'conflict' | 'rejected-changes') => void
  /** Map of node type names to attribute keys to ignore when diffing */
  ignoreAttrs: Record<string, string[]>
}

/// A position range in both old and new documents.
export interface DiffRange {
  /** Capture the review version when displaying a range to reject stale actions. */
  version?: number
  fromA: number
  toA: number
  fromB: number
  toB: number
}

/// The range of a rejected change. See `isChangeRejected`.
export interface RejectedRange {
  /** The range in the new document. It is stable, because that document
   *  never changes. It is empty when the change only deletes content. */
  fromB: number
  toB: number
  /** The range in the current document, which moves with each change of
   *  the document. It tells a deletion apart from the others. A reject
   *  with no range of the current document does not have it. */
  fromA?: number
  toA?: number
}

/// Changes that a review accepts or rejects as one. `fromA` to `toA` and
/// `fromB` to `toB` cover all of `changes`. See `getPendingUnits`.
export interface DiffUnit extends DiffRange {
  changes: readonly Change[]
}

/// Actions that can be dispatched to the diff plugin.
export type DiffAction =
  | { type: 'start'; newDoc: Node }
  | { type: 'accept'; changeIndex: number }
  /// Reject a change. With `fromA` and `toA`, a deletion that shares
  /// content with that range of the current doc is rejected too, also
  /// later. Without them, the plugin keeps only the range of newDoc, and
  /// a deletion is rejected only when it is strictly inside that range,
  /// or when the range is empty and at the same position. See
  /// `isChangeRejected`.
  | ({ type: 'reject' } & RejectedRange)
  | { type: 'acceptRange'; range: DiffRange }
  | { type: 'rejectRange'; range: DiffRange }
  /// Accept all pending changes. The document change is in the same
  /// transaction. Without `partial`, the review ends. With `partial:
  /// true`, some changes could not apply: the plugin computes the diff
  /// again and keeps the review open with the changes that are left.
  | { type: 'acceptAll'; partial?: boolean }
  | { type: 'clear' }
