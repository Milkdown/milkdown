import type { Ctx } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'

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
  /// The maximum number of characters that one write can write.
  readonly maxWriteChars: number
  /// The current editor state.
  readonly getState: () => EditorState
  /// The markdown of the top-level block at `index` of `doc`, without
  /// the trailing newline. It is the same as the part of the block in
  /// the markdown of the full document.
  readonly serializeBlock: (doc: Node, index: number) => string
  /// The signature of a block without the attrs of
  /// `agentConfig.ignoreAttrs`. Two blocks with the same signature have
  /// the same content.
  readonly signature: (node: Node) => string
  /// Record that the agent saw the content of these blocks. Call it for
  /// each block whose content is in a result. Set `full` only when the
  /// complete markdown of each block is in the result. See `ReadRecord`.
  readonly markRead: (
    blocks: Iterable<BlockRefEntry>,
    options: { readonly full: boolean }
  ) => void
  /// Record that the agent saw the characters from `from` to `to` of the
  /// markdown of a block, which has `length` characters. When the parts
  /// that the agent saw at one rev cover the markdown from 0 to its end,
  /// the record becomes full. See `ReadRecord.seen`.
  readonly markReadRange: (
    block: BlockRefEntry,
    from: number,
    to: number,
    length: number
  ) => void
  /// Dispatch a change of the agent, with the calls of the history
  /// adapter around it. Returns `false` when the editor did not accept
  /// the transaction, for example because a plugin filtered it out, or
  /// when the editor is read-only in the `'direct'` mode. Then the
  /// document did not change.
  readonly dispatch: (tr: Transaction) => boolean
  /// `false` when the session cannot write now because the editor is
  /// read-only. In the `'review'` mode it is always `true`, because a
  /// write goes to the working document.
  readonly writable: () => boolean
  /// Check a change of a write tool before `dispatch`, in the same
  /// synchronous step: the read-only check of the `'direct'` mode, then
  /// `agentConfig.checkWrite`. Returns the error result when the change
  /// must not happen. Throws for an error of the hook.
  readonly checkWrite: (
    tool: string,
    input: unknown,
    tr: Transaction,
    range: WriteRange
  ) => AgentToolResult | undefined
  /// What the agent last saw of each block. A write tool compares it with
  /// the current rev to find a stale block.
  readonly reads: ReadonlyMap<string, ReadRecord>
  /// `true` when the session has a tool with the name `name`. A host can
  /// remove tools of this package with `agentConfig.buildTools`. Before
  /// the list of tools is complete, it is `false` for each name.
  readonly hasTool: (name: string) => boolean
}

/// The top-level blocks that a write replaces. See `AgentWrite`.
export interface WriteRange {
  /// The index of the first block, in the document before and after.
  readonly index: number
  /// The number of blocks of the document before the write.
  readonly removed: number
  /// The number of blocks of the document after the write.
  readonly added: number
}

/// What the agent last saw of one block.
///
/// When the agent sees a block at a new rev, the record takes this rev,
/// and `full` tells if the agent saw the complete markdown. A partial
/// read at the same rev as an earlier read does not make the record
/// less complete, because the agent still knows what it saw.
///
/// The markdown of a block can change with no change of its rev: a list
/// right after a list gets the other marker when the list before it
/// changes. Then a read record at the current rev has the old marker,
/// and `edit_block` with the old marker in `old_text` returns
/// `no_match` with the current markdown.
export interface ReadRecord {
  /// The rev of the block when the agent last saw it.
  readonly rev: number
  /// `true` when the agent saw the complete markdown of the block at
  /// `rev`: in one result, or in parts that cover all of it.
  readonly full: boolean
  /// For a block that the agent saw in parts, such as a block that is
  /// too large for one read: the agent saw the markdown from character
  /// 0 to this character at `rev`, without a gap.
  readonly seen?: number
}

/// A tool before the session adds its checks. `run` gets the raw input
/// and does its own input checks. The session checks the signal, the
/// state of the session and `canUse` before it calls `run`.
///
/// `approved` is the state of `getState` before the session waited for
/// `canUse`, when `canUse` is set. The host allowed the call for this
/// state, so a write tool checks that its target did not change after
/// it. See `checkApproved`. A host tool gets it as `approvedState`.
export interface ToolSpec {
  readonly name: string
  readonly description: string
  readonly inputSchema: JSONSchema
  readonly readOnly: boolean
  readonly run: (
    input: unknown,
    signal?: AbortSignal,
    approved?: EditorState
  ) => AgentToolResult | Promise<AgentToolResult>
}

/// The words that tell the model how to read a block again, for a
/// message such as `Read block b3${hint} before you change it.`: ` with
/// read_document` when the session has this tool, else no words.
export function readHint(context: ToolContext): string {
  return context.hasTool('read_document') ? ' with read_document' : ''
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
