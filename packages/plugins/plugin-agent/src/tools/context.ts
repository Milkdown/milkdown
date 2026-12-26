import type { Ctx } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'
import type { EditorState } from '@milkdown/prose/state'

import type { AgentToolResult, BlockRefEntry, JSONSchema } from '../types'

import { fail } from '../__internal__/result'
import { getBlockRefs } from '../block-refs'
import { parseRef } from '../format'

/// A top-level block of the document with its ref.
export interface Block extends BlockRefEntry {
  /// The index of the block in the children of the doc node.
  readonly index: number
  /// The block node.
  readonly node: Node
}

/// What a tool of a session can use. The session makes one context and
/// gives it to each tool.
export interface ToolContext {
  readonly ctx: Ctx
  /// The maximum number of characters that one read returns.
  readonly maxReadChars: number
  /// The current editor state.
  readonly getState: () => EditorState
  /// The markdown of a top-level block, without the trailing newline.
  readonly serializeBlock: (node: Node) => string
  /// Record that the agent saw the content of these blocks. Call it for
  /// each block whose content is in a result. Set `full` only when the
  /// complete markdown of each block is in the result. See `ReadRecord`.
  readonly markRead: (
    blocks: Iterable<BlockRefEntry>,
    options: { readonly full: boolean }
  ) => void
  /// What the agent last saw of each block. A write tool compares it with
  /// the current rev to find a stale block.
  readonly reads: ReadonlyMap<string, ReadRecord>
}

/// What the agent last saw of one block.
///
/// When the agent sees a block at a new rev, the record takes this rev,
/// and `full` tells if the result had the complete markdown. When the
/// agent sees a part of a block at the same rev as a full read, the
/// record stays full, because the agent still knows the full block.
export interface ReadRecord {
  /// The rev of the block when the agent last saw it.
  readonly rev: number
  /// `true` when the agent saw the complete markdown of the block at
  /// `rev` in one result.
  readonly full: boolean
}

/// A tool before the session adds its checks. `run` gets the raw input
/// and does its own input checks. The session checks the signal, the
/// state of the session and `canUse` before it calls `run`.
export interface ToolSpec {
  readonly name: string
  readonly description: string
  readonly inputSchema: JSONSchema
  readonly readOnly: boolean
  readonly run: (
    input: unknown,
    signal?: AbortSignal
  ) => AgentToolResult | Promise<AgentToolResult>
}

/// Make a tool for the context of a session.
export type ToolFactory = (context: ToolContext) => ToolSpec

/// Get the top-level blocks of `state` with their refs.
export function getBlocks(state: EditorState): Block[] {
  const entries = getBlockRefs(state)
  const { doc } = state
  if (entries.length !== doc.childCount)
    throw new Error(
      `The block refs do not match the document: ${entries.length} refs for ${doc.childCount} blocks. Use the agent plugin in the editor.`
    )
  return entries.map((entry, index) => ({
    ref: entry.ref,
    rev: entry.rev,
    index,
    node: doc.child(index),
  }))
}

/// The error result for an input that does not match the schema.
export function invalidInput(tool: string, message: string): AgentToolResult {
  return fail('invalid_input', `Invalid input for ${tool}: ${message}`)
}

/// Find the block for the ref in the property `key` of an input. Returns
/// an error result when the value is not a ref or no block has the ref.
export function findBlock(
  blocks: readonly Block[],
  tool: string,
  key: string,
  value: string
): { ok: true; block: Block } | { ok: false; result: AgentToolResult } {
  const ref = parseRef(value)
  if (ref === undefined)
    return {
      ok: false,
      result: invalidInput(
        tool,
        `"${key}" must be a block ref such as "b7". Got ${JSON.stringify(value)}.`
      ),
    }
  const block = blocks.find((item) => item.ref === ref)
  if (!block)
    return {
      ok: false,
      result: fail(
        'unknown_block',
        `No block has the ref "${ref}" (from "${key}"). The block was deleted, or the ref is wrong. Call get_outline or read_document to get the current refs.`
      ),
    }
  return { ok: true, block }
}
