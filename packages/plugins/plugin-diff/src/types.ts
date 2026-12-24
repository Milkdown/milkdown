import type { Change } from '@milkdown/prose/changeset'
import type { Node } from '@milkdown/prose/model'

/// The diff plugin state.
export interface DiffState {
  /** After synchronization, explicit ranges must identify their target. */
  rebased?: boolean
  /** The target (new) document that we're diffing toward */
  newDoc: Node
  /** Current changes between current doc and newDoc (recomputed on doc change) */
  changes: readonly Change[]
  /** The ranges of the rejected changes */
  rejectedRanges: RejectedRange[]
  /** Whether the diff review is currently active */
  active: boolean
}

/// Configuration options for the diff plugin.
export interface DiffConfig {
  /** Map of node type names to attribute keys to ignore when diffing */
  ignoreAttrs: Record<string, string[]>
}

/// A position range in both old and new documents.
export interface DiffRange {
  /** Pass the target at selection time. Required after a rebase unless passing a current Change object. */
  newDoc?: Node
  fromA: number
  toA: number
  fromB: number
  toB: number
}

/// The range of a rejected change.
export interface RejectedRange {
  /** The range in the new document. It is stable, because that document
   *  never changes. It is empty when the change only deletes content. */
  fromB: number
  toB: number
  /** The range in the current document, which moves with each accepted
   *  change. It tells a deletion apart from the others. */
  fromA?: number
  toA?: number
}

/// Actions that can be dispatched to the diff plugin.
export type DiffAction =
  | { type: 'start'; newDoc: Node }
  | { type: 'accept'; changeIndex: number }
  | ({ type: 'reject' } & RejectedRange)
  | { type: 'acceptRange'; range: DiffRange }
  | { type: 'rejectRange'; range: DiffRange }
  | { type: 'acceptAll' }
  | { type: 'clear' }
