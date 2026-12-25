import type { Node } from '@milkdown/prose/model'

/// The configuration of the agent plugin.
export interface AgentConfig {
  /// A map of node type names to the attrs that do not count as content.
  /// A change of only these attrs does not increase the rev of a block.
  /// The comparison skips these attrs at each level of a block, for
  /// example in a heading inside a blockquote.
  ignoreAttrs?: Record<string, string[]>
}

/// The reference of one top-level block of the document.
export interface BlockRefEntry {
  /// The ID of the block, such as `b12`. Between its create and its
  /// destroy, an editor never gives the same ID to two blocks, also after
  /// a block is deleted. An editor that is created again starts at `b1`
  /// again, so do not keep an ID across a destroy.
  readonly ref: string
  /// The revision of the block. It starts at 0. It increases by 1 each
  /// time the content of the block changes.
  readonly rev: number
}

/// A block reference that points to a block of the current document.
export interface ResolvedBlockRef {
  /// The index of the block in the children of the doc node.
  readonly index: number
  /// The position before the block.
  readonly pos: number
  /// The block node.
  readonly node: Node
  /// The revision of the block. See `BlockRefEntry.rev`.
  readonly rev: number
}
