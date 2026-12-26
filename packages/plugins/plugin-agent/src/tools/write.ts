import type { Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'

import { editorViewCtx, parserCtx } from '@milkdown/core'
import { Fragment, Slice } from '@milkdown/prose/model'

import type { AgentToolResult, BlockRefEntry } from '../types'
import type { Block, ToolContext, WriteRange } from './context'

import { codePoints } from '../__internal__/input'
import { errorReason, fail, ok } from '../__internal__/result'
import {
  blockSeparator,
  cutText,
  formatBlock,
  formatMarker,
  formatResult,
  normalizeMarkdown,
} from '../format'
import { findBlock, getBlocks, invalidInput, readHint } from './context'

/// The shared steps of the tools that change the document. A write
/// tool runs in one synchronous step after the checks of the session.
/// Thus it reads the refs and the revs from the state at the time of the
/// write, also when the document changed while `canUse` waited.

/// The part of a tool description about the result of a write.
export const writeResultDescription = [
  'The result gives the refs of the blocks that now hold the new content. When a ref is no longer valid after the call, the result says so.',
  'When the editor stores your Markdown in a different form, for example with another list marker, the result shows the stored Markdown in the same format as read_document. Use the stored form for old_text of edit_block.',
  'After the call, you do not need to read the new blocks again.',
].join(' ')

/// The part of a tool description about the read before a write.
export function readFirstDescription(tool: string): string {
  return [
    'Before the call, read each block of the range in full with read_document.',
    `When a block of the range changed after your last full read, or you did not read it in full, ${tool} does not run. Then the result is a stale error with the current Markdown of these blocks. Check that your change is still correct for this content, then call ${tool} again.`,
  ].join(' ')
}

/// The part of a tool description about lists next to lists.
export const listDescription =
  'Two lists that are next to each other need different markers, such as - and *, or 1. and 1). With the same marker, they become one list. A list that you write next to another list stays a separate list. To add an item to a list, use edit_block on the list.'

/// The part of a tool description about a locked editor.
export const lockedDescription =
  'When the editor is locked, for example while the user reviews changes, the result is an editor_locked error and the document does not change. Then stop and tell the user.'

/// The position before the top-level block at `index`, or after the
/// last block when `index` is the number of blocks.
function blockPos(doc: Node, index: number): number {
  let pos = 0
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize
  return pos
}

/// Check the size of a text that a tool writes. The size counts Unicode
/// code points, as `maxLength` of the input schema does.
export function checkWriteSize(
  context: ToolContext,
  tool: string,
  key: string,
  text: string
): AgentToolResult | undefined {
  const size = codePoints(text)
  if (size <= context.maxWriteChars) return undefined
  return invalidInput(
    tool,
    `"${key}" has ${size} characters, more than the limit of ${context.maxWriteChars}. Split the change into several smaller calls.`
  )
}

const markerLine = /^\[b\d+\]$/

/// The start of the token of `parseInContext`.
const tokenStart = 'milkdownagentend'

/// The number of tokens that `parseInContext` tries.
const maxTokenTries = 5

/// The result of `parseInContext`. For a failure, `fix` tells the model
/// what to change before it calls the tool again.
type Parsed =
  | { ok: true; content: Fragment }
  | { ok: false; reason: string; fix?: string }

/// Parse `markdown` into the top-level blocks that replace the blocks
/// from index `from` to index `to` (not included) of `state`.
///
/// Markdown can depend on other parts of the document, for example a
/// footnote reference on its definition. Thus the function parses the
/// markdown together with the markdown of the other blocks: the
/// markdown, a blank line, a paragraph with a token that does not occur
/// in the text, a blank line, and the other blocks. The blocks before the
/// paragraph with the token are the result. The blocks of the range are
/// not in the context, because the result replaces them.
///
/// The parser decodes character references, so a text that does not
/// have the token can give the token. Thus the token must occur exactly
/// once in all text of the result, at each depth and in each attr. When
/// it occurs more than once, the function tries the next token. Else the
/// one occurrence must be a top-level paragraph with only the token. If it
/// is not, a block of the markdown is not closed, for example a code
/// fence, and this block takes in the paragraph with the token. Then the
/// function fails, because a parse of the markdown alone can lose a
/// reference to a definition in another block. Markdown with only white
/// space gives no blocks.
function parseInContext(
  context: ToolContext,
  state: EditorState,
  from: number,
  to: number,
  markdown: string
): Parsed {
  if (normalizeMarkdown(markdown) === '')
    return { ok: true, content: Fragment.empty }

  const parser = context.ctx.get(parserCtx)
  const { doc } = state
  const { topNodeType } = doc.type.schema
  const parts: string[] = []
  for (let i = 0; i < doc.childCount; i++) {
    if (i >= from && i < to) continue
    const part = context.serializeBlock(doc, i)
    if (part) parts.push(part)
  }
  const around = parts.join(blockSeparator)

  let n = 0
  for (let tries = 0; tries < maxTokenTries; tries++, n++) {
    while (
      markdown.includes(`${tokenStart}${n}`) ||
      around.includes(`${tokenStart}${n}`)
    )
      n++
    const token = `${tokenStart}${n}`

    let parsed: Node | null | undefined
    try {
      parsed = parser(`${markdown}\n\n${token}\n\n${around}`)
    } catch (error) {
      const reason = errorReason(error)
      return {
        ok: false,
        reason: `the parser failed with the error "${reason}".`,
      }
    }
    if (!parsed || parsed.type !== topNodeType)
      return { ok: false, reason: 'the parser did not return a document.' }

    if (countToken(parsed, token) > 1) continue
    const { children } = parsed
    const index = children.findIndex((child) => isToken(child, token))
    if (index >= 0)
      return { ok: true, content: Fragment.fromArray(children.slice(0, index)) }
    return {
      ok: false,
      reason:
        'a block of the Markdown is not closed, for example a code fence without its closing fence, or an HTML block such as <pre> or <!-- without its end. A closing fence needs the same indent as its opening fence, and no text after it.',
      fix: 'Close the block',
    }
  }
  return {
    ok: false,
    reason: `the Markdown has text that starts with "${tokenStart}". The tool uses such text for an internal step.`,
    fix: 'Write this text in a different form, for example as inline code',
  }
}

/// `true` when `markdown` reads back as the block at `index` of `state`,
/// without the attrs of `agentConfig.ignoreAttrs`.
///
/// The function first parses the markdown alone, because that is fast.
/// The serializer escapes text that the parser could read as a
/// reference, so a context cannot change a block that reads back alone.
/// Only when the markdown alone does not give the block, the function
/// parses it in the context of the document.
export function readsBack(
  context: ToolContext,
  state: EditorState,
  index: number,
  markdown: string
): boolean {
  const expected = context.signature(state.doc.child(index))
  const same = (content: Fragment) =>
    content.childCount === 1 &&
    context.signature(content.firstChild!) === expected
  try {
    const alone = context.ctx.get(parserCtx)(markdown)
    if (alone && same(alone.content)) return true
  } catch {
    // Parse in the context below.
  }
  const parsed = parseInContext(context, state, index, index + 1, markdown)
  return parsed.ok && same(parsed.content)
}

/// The number of times that `token` occurs in `doc`: in the text of each
/// textblock, and in the attrs of each node and mark, such as the source
/// of an HTML node.
function countToken(doc: Node, token: string): number {
  const inText = (text: string) => text.split(token).length - 1
  const inAttrs = (attrs: Record<string, unknown>) => {
    let count = 0
    for (const value of Object.values(attrs)) {
      if (typeof value === 'string') count += inText(value)
      else if (value && typeof value === 'object')
        count += inText(JSON.stringify(value))
    }
    return count
  }
  let count = 0
  doc.descendants((node) => {
    count += inAttrs(node.attrs)
    for (const mark of node.marks) count += inAttrs(mark.attrs)
    if (node.isTextblock) count += inText(node.textContent)
    return true
  })
  return count
}

/// `true` for a paragraph that has only the text `token`.
function isToken(node: Node, token: string): boolean {
  const text = node.firstChild
  return (
    node.isTextblock &&
    !node.type.spec.code &&
    node.childCount === 1 &&
    !!text?.isText &&
    text.text === token &&
    text.marks.length === 0
  )
}

/// Parse markdown from the model with `parseInContext`, and check the
/// result. `key` is the input property of the markdown.
export function parseBlocks(
  context: ToolContext,
  tool: string,
  key: string,
  markdown: string,
  state: EditorState,
  from: number,
  to: number
): { ok: true; content: Fragment } | { ok: false; result: AgentToolResult } {
  const parseFailed = (reason: string, fix = 'Check the Markdown') => ({
    ok: false as const,
    result: fail(
      'parse_failed',
      `${tool} could not use the Markdown: ${reason} The document did not change. ${fix}, then call ${tool} again.`
    ),
  })

  const parsed = parseInContext(context, state, from, to, markdown)
  if (!parsed.ok) return parseFailed(parsed.reason, parsed.fix)
  const { content } = parsed
  try {
    content.forEach((node) => node.check())
  } catch (error) {
    const reason = errorReason(error)
    return parseFailed(
      `the parsed content is not valid in this editor (${reason}).`
    )
  }

  // A model can copy a marker line from a read result. A line in a code
  // block is content.
  let marker: string | undefined
  content.forEach((node) => {
    if (marker || !node.isTextblock || node.type.spec.code) return
    marker = node
      .textBetween(0, node.content.size, '\n', '\n')
      .split('\n')
      .map((line) => line.trim())
      .find((line) => markerLine.test(line))
  })
  if (marker)
    return {
      ok: false,
      result: invalidInput(
        tool,
        `"${key}" has the marker line ${marker}. Markers are not part of the document. Remove the marker lines, then call ${tool} again.`
      ),
    }
  return { ok: true, content }
}

/// Make the content that replaces the blocks from index `from` to index
/// `to` (not included) valid at this place. When `content` is empty and
/// the document needs a block there, for example because a document
/// must have one block, add the blocks that the document needs. Returns
/// `filled: true` in this case.
export function fitBlocks(
  state: EditorState,
  tool: string,
  from: number,
  to: number,
  content: Fragment
):
  | { ok: true; content: Fragment; filled: boolean }
  | { ok: false; result: AgentToolResult } {
  const { doc } = state
  if (doc.canReplace(from, to, content))
    return { ok: true, content, filled: false }

  if (content.size === 0) {
    const rest = doc.content.cut(blockPos(doc, to))
    const fill = doc.contentMatchAt(from).fillBefore(rest, true)
    if (fill && doc.canReplace(from, to, fill))
      return { ok: true, content: fill, filled: true }
  }
  return {
    ok: false,
    result: fail(
      'parse_failed',
      `The Markdown gives content that cannot be at this place in the document. The document did not change. Write other Markdown, or call ${tool} for another place.`
    ),
  }
}

/// Make a transaction that replaces the top-level blocks from index
/// `from` to index `to` (not included) with `content`. The transaction
/// changes only the part that differs, so that the selection of the
/// user in an unchanged part of a block stays where it is, and a
/// collaborative binding writes less. Returns `null` when `content` is
/// the same as the blocks.
export function replaceBlocks(
  state: EditorState,
  from: number,
  to: number,
  content: Fragment
): Transaction | null {
  const { doc } = state
  const start = blockPos(doc, from)
  const end = blockPos(doc, to)
  const old = doc.slice(start, end).content
  const diffStart = old.findDiffStart(content)
  if (diffStart === null) return null

  const full = () => state.tr.replaceWith(start, end, content)
  let { a: endA, b: endB } = old.findDiffEnd(content)!
  // The common end can overlap the common start, for example when a
  // text repeats. Move the end back after the start.
  const overlap = diffStart - Math.min(endA, endB)
  if (overlap > 0) {
    endA += overlap
    endB += overlap
  }

  try {
    const target = doc.type.create(null, content)
    const tr = state.tr.replace(
      start + diffStart,
      start + endA,
      target.slice(diffStart, endB)
    )
    // The small step must give the same document as the full replace.
    // If it does not, use the full replace.
    const expected = doc.replace(start, end, new Slice(content, 0, 0))
    return tr.doc.eq(expected) ? tr : full()
  } catch {
    return full()
  }
}

/// The blocks of the new state that hold the content of a write. The
/// write replaced the blocks from index `from` to index `to` (not
/// included) of `blocks` with `nodes`: the top-level nodes that the
/// transaction of the write put there, in the document of the
/// transaction.
///
/// A plugin can change the document in the same dispatch: add a block,
/// such as a trailing paragraph, remove a block around the range, or
/// change a written block. Thus the function finds the written blocks by
/// node, not by position. It looks between the nearest blocks around the
/// range that are still in the new state, and takes `nodes` in order. A
/// change of a plugin keeps the node objects of the blocks that it does
/// not change, so the function first looks for the same node object.
/// Else it takes an equal node, and else a node with the same
/// `signature`, which ignores the attrs of `agentConfig.ignoreAttrs`. It
/// takes such a node only when it is the only match in the rest of the
/// range, because a plugin can add a copy of a written block. `missing`
/// is the number of nodes that it did not find. `removed` has the refs of
/// the range that are not in the new state.
export function findWritten(
  blocks: readonly Block[],
  from: number,
  to: number,
  nodes: readonly Node[],
  state: EditorState,
  signature: (node: Node) => string
): { written: Block[]; removed: string[]; missing: number } {
  const next = getBlocks(state)
  const indexOf = new Map(next.map((block, i) => [block.ref, i]))
  let start = 0
  for (let i = from - 1; i >= 0; i--) {
    const at = indexOf.get(blocks[i]!.ref)
    if (at === undefined) continue
    start = at + 1
    break
  }
  let end = next.length
  for (let i = to; i < blocks.length; i++) {
    const at = indexOf.get(blocks[i]!.ref)
    if (at === undefined) continue
    end = Math.max(start, at)
    break
  }

  // The positions in the range, in order, for each key. `from` skips
  // the positions before the cursor, which only grows.
  type Positions = { readonly at: number[]; from: number }
  const index = <K>(key: (block: Block) => K) => {
    const map = new Map<K, Positions>()
    for (let i = start; i < end; i++) {
      const k = key(next[i]!)
      const entry = map.get(k)
      if (entry) entry.at.push(i)
      else map.set(k, { at: [i], from: 0 })
    }
    return map
  }
  let cursor = start
  const rest = (entry: Positions | undefined) => {
    if (!entry) return []
    while (entry.from < entry.at.length && entry.at[entry.from]! < cursor)
      entry.from++
    return entry.at.slice(entry.from)
  }

  // One node object can be at several positions.
  const byNode = index((block) => block.node)
  // Only for the nodes that are not found by identity. An equal node has
  // the same signature, so this index also gives the equal nodes.
  let bySignature: Map<string, Positions> | undefined

  const written: Block[] = []
  let missing = 0
  for (const node of nodes) {
    let found = rest(byNode.get(node))
    if (found.length === 0) {
      bySignature ??= index((block) => signature(block.node))
      const same = rest(bySignature.get(signature(node)))
      // Two equal nodes are enough to know that the match is ambiguous.
      const equal: number[] = []
      for (const i of same) {
        if (!next[i]!.node.eq(node)) continue
        equal.push(i)
        if (equal.length > 1) break
      }
      found = equal.length > 0 ? equal : same
    }
    // More than one match does not tell which block holds the content.
    if (found.length !== 1) {
      missing++
      continue
    }
    written.push(next[found[0]!]!)
    cursor = found[0]! + 1
  }

  const removed = blocks
    .slice(from, to)
    .map((block) => block.ref)
    .filter((ref) => !indexOf.has(ref))
  return { written, removed, missing }
}

/// The status lines and the body about the stored form of the written
/// blocks. When the stored markdown is the same as `expected` after
/// normalization, there is no body. The normalization changes CRLF line
/// ends to LF, but the stored markdown has only LF. Thus, for `expected`
/// with a CR, the function always shows the stored form, so that the
/// model does not use its CRLF text for `old_text`.
export function storedForm(
  context: ToolContext,
  state: EditorState,
  written: readonly Block[],
  expected: string
): { status: string[]; body: string } {
  if (written.length === 0) return { status: [], body: '' }
  if (
    written.every(
      (block) => block.node.isTextblock && block.node.content.size === 0
    )
  )
    return {
      status: [
        `The Markdown gives no content, so the new ${written.length === 1 ? 'block is' : 'blocks are'} empty.`,
      ],
      body: '',
    }
  const parts = written.map((block) =>
    context.serializeBlock(state.doc, block.index)
  )
  if (
    !expected.includes('\r') &&
    normalizeMarkdown(parts.join(blockSeparator)) ===
      normalizeMarkdown(expected)
  )
    return { status: [], body: '' }
  return {
    status: [
      'The editor stores this Markdown in a different form. The stored Markdown of the new blocks follows. Use it for old_text in the next edit_block call.',
    ],
    body: written
      .map((block, i) => formatBlock(block.ref, parts[i]!))
      .join(blockSeparator),
  }
}

/// Show the current markdown of `blocks`, in the format of
/// read_document, within the read limit. Record what the result shows
/// as reads. Returns the status lines about the blocks that do not fit,
/// and the body.
export function showBlocks(
  context: ToolContext,
  state: EditorState,
  blocks: readonly Block[],
  tool: string
): { status: string[]; body: string } {
  const budget = context.maxReadChars
  const parts: string[] = []
  const shown: Block[] = []
  const status: string[] = []
  let cut = false
  let used = 0
  for (const block of blocks) {
    const markdown = context.serializeBlock(state.doc, block.index)
    const formatted = formatBlock(block.ref, markdown)
    const cost =
      (parts.length > 0 ? blockSeparator.length : 0) + formatted.length
    if (used + cost <= budget) {
      parts.push(formatted)
      shown.push(block)
      used += cost
      continue
    }
    if (parts.length === 0) {
      const head = `${formatMarker(block.ref)}\n`
      const part = cutText(markdown, Math.max(0, budget - head.length))
      parts.push(head + part)
      context.markReadRange(block, 0, part.length, markdown.length)
      status.push(
        `Block ${block.ref} does not fit in the limit of ${budget} characters. The result shows the characters 0 to ${part.length} of its ${markdown.length} characters of Markdown. To read the rest, call read_document with {"from": "${block.ref}", "offset": ${part.length}}. Then call ${tool} again.`
      )
      shown.push(block)
      cut = true
    }
    break
  }
  context.markRead(cut ? [] : shown, { full: true })
  const rest = blocks.slice(shown.length)
  if (rest.length > 0)
    status.push(
      `The limit of ${budget} characters stopped the result before ${refList(rest)}. Call read_document to read ${rest.length === 1 ? 'this block' : 'these blocks'}. Then call ${tool} again.`
    )
  return { status, body: parts.join(blockSeparator) }
}

/// Find the range of blocks from the ref `from` to the ref `to`, which
/// is `from` when it is not set. Returns an error result for a bad ref
/// or a reversed range.
export function findRange(
  blocks: readonly Block[],
  tool: string,
  from: string,
  to: string | undefined
): { ok: true; range: Block[] } | { ok: false; result: AgentToolResult } {
  const first = findBlock(blocks, tool, 'from', from)
  if (!first.ok) return first
  const last = to === undefined ? first : findBlock(blocks, tool, 'to', to)
  if (!last.ok) return last
  if (first.block.index > last.block.index)
    return {
      ok: false,
      result: invalidInput(
        tool,
        `"from" (${first.block.ref}) comes after "to" (${last.block.ref}) in the document. Swap the two refs.`
      ),
    }
  return {
    ok: true,
    range: blocks.slice(first.block.index, last.block.index + 1),
  }
}

/// The result for a write of blocks that the agent did not read in full
/// at their current rev. Returns `undefined` when all blocks are read.
export function checkStale(
  context: ToolContext,
  state: EditorState,
  range: readonly Block[],
  tool: string
): AgentToolResult | undefined {
  const stale = range.filter((block) => {
    const read = context.reads.get(block.ref)
    return !read?.full || read.rev !== block.rev
  })
  if (stale.length === 0) return undefined

  const one = stale.length === 1
  const { status, body } = showBlocks(context, state, stale, tool)
  return fail(
    'stale',
    formatResult(
      [
        `${tool} did not run, and the document did not change. You did not read ${one ? `block ${stale[0]!.ref}` : `the blocks ${refList(stale)}`} in full at ${one ? 'its' : 'their'} current content. ${one ? 'It' : 'They'} changed after your last read, or you did not read ${one ? 'it' : 'them'} before, or you read only a part.`,
        `The current Markdown of ${one ? 'this block' : 'these blocks'} follows. Make sure that your change is still correct for this content, then call ${tool} again.`,
        ...status,
      ],
      body
    )
  )
}

/// The result for a write whose range changed while `canUse` waited.
/// The host allowed the call for the state `approved`, and `range` is the
/// range of the write in `state`. Returns `undefined` when `approved`
/// has the same blocks in the range, in the same order and at the same
/// revs. Else the result is a stale error with the current markdown of
/// the range, which it records as read.
export function checkApproved(
  context: ToolContext,
  state: EditorState,
  approved: EditorState | undefined,
  range: readonly Block[],
  tool: string
): AgentToolResult | undefined {
  if (!approved || approved.doc === state.doc) return undefined
  const before = getBlocks(approved)
  const first = before.findIndex((block) => block.ref === range[0]!.ref)
  const same =
    first >= 0 &&
    range.every((block, i) => {
      const old = before[first + i]
      return old?.ref === block.ref && old.rev === block.rev
    })
  if (same) return undefined

  const { status, body } = showBlocks(context, state, range, tool)
  return fail(
    'stale',
    formatResult(
      [
        `The blocks of the range changed while ${tool} waited for permission, so ${tool} did not run, and the document did not change. The range is not the range that the host allowed.`,
        `The current Markdown of the range follows. Make sure that your change is still correct for this content, then call ${tool} again.`,
        ...status,
      ],
      body
    )
  )
}

/// The result of a write that gives the content that the document
/// already has, so there is no transaction to dispatch. In the
/// `'direct'` mode, a read-only editor gives the same `editor_locked`
/// error as for a write that changes the document, so that the model
/// stops in the two cases. In the `'review'` mode the result is `ok`.
export function unchangedResult(
  context: ToolContext,
  tool: string,
  text: string
): AgentToolResult {
  return context.writable() ? ok(text) : lockedResult(context, tool)
}

/// The result for a transaction that the editor did not accept. Call it
/// right after the dispatch, so that it tells the reason of that time.
export function lockedResult(
  context: ToolContext,
  tool: string
): AgentToolResult {
  if (!context.ctx.get(editorViewCtx).editable)
    return fail(
      'editor_locked',
      `The editor is read-only now, so ${tool} did not change the document. Do not try again now. Stop changing the document, and tell the user that the editor is read-only.`
    )
  return fail(
    'editor_locked',
    `The editor did not accept the change of ${tool}, so the document did not change. The editor is locked now, for example while the user reviews other changes or while text streams into it. Do not try again now. Stop changing the document, and tell the user that the editor is locked.`
  )
}

/// The maximum number of characters of the reason of the host in a
/// `refused` result.
const maxReasonChars = 1000

/// The result for a change that `agentConfig.checkWrite` refused.
export function refusedResult(tool: string, reason: string): AgentToolResult {
  // One line, so that a reason cannot look like a list of blocks with
  // marker lines.
  // Split and trim, not one pattern with spaces on the two sides of the
  // line break: such a pattern takes quadratic time on a long run of
  // spaces.
  const text = reason
    .split(/[\r\n\u2028\u2029]+/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join(' ')
  const shown =
    text.length > maxReasonChars ? `${cutText(text, maxReasonChars)}…` : text
  return fail(
    'refused',
    `The host does not allow this change of ${tool}, so the document did not change. This call did not change the refs or your reads. Do not try the same change again. Make a different change that follows the reason of the host, or tell the user why you cannot make the change. The reason of the host:\n${shown}`
  )
}

/// The place of a write: it replaces the blocks from index `from` to
/// index `to` (not included) of `blocks` with the top-level nodes of
/// `content`. See `findWritten`.
export interface WritePlace {
  readonly blocks: readonly Block[]
  readonly from: number
  readonly to: number
  /// The new blocks, in the same order as in the transaction.
  readonly content: Fragment
}

/// The blocks of a write in the state after the dispatch. See
/// `findWritten`.
export interface Written {
  readonly state: EditorState
  readonly written: Block[]
  readonly removed: string[]
}

/// Check the change of a write tool with `context.checkWrite`, dispatch
/// it, then make the text of its result with `report`. `input` is the
/// input of the tool. Returns the error result when the check refuses the
/// change or the editor does not accept it. When `report` returns,
/// record the written blocks as read, with `full`. When the function
/// does not find all written blocks, it does not call `report` and
/// records no read, so that no other block gets the read record of a
/// written block. Call it in the same synchronous step as the stale
/// check.
///
/// After the change is in the document, an error must not look like a
/// failed write, because a model that calls the tool again makes the
/// change a second time. Thus, for an error in the dispatch after the
/// change, or in `report`, the function returns a success that says
/// this, and records no read: the result does not show the stored form.
export function commitWrite(
  context: ToolContext,
  tool: string,
  input: unknown,
  tr: Transaction,
  place: WritePlace,
  full: boolean,
  report: (written: Written) => string
): AgentToolResult {
  const range: WriteRange = {
    index: place.from,
    removed: place.to - place.from,
    added: place.content.childCount,
  }
  const refused = context.checkWrite(tool, input, tr, range)
  if (refused) return refused

  const before = context.getState().doc
  let failure: { error: unknown } | undefined
  try {
    if (!context.dispatch(tr)) return lockedResult(context, tool)
  } catch (error) {
    if (context.getState().doc === before) throw error
    failure = { error }
  }

  let written: Written | undefined
  try {
    const state = context.getState()
    const { blocks, from, to, content } = place
    // The transaction can make new node objects, for example for a
    // change of a part of a block. Thus take the nodes of its document.
    const nodes: Node[] = []
    for (let i = 0; i < content.childCount; i++)
      nodes.push(tr.doc.child(from + i))
    const found = findWritten(blocks, from, to, nodes, state, context.signature)
    written = { state, ...found }
    if (!failure && found.missing > 0)
      return partialResult(tool, written, readHint(context))
    if (!failure) {
      const text = report(written)
      context.markRead(written.written, { full })
      return ok(text)
    }
  } catch (error) {
    failure ??= { error }
  }
  return appliedResult(tool, failure!.error, written, readHint(context))
}

/// The result for a change that is in the document, when a plugin
/// changed written blocks in the same dispatch.
function partialResult(
  tool: string,
  written: Written,
  hint: string
): AgentToolResult {
  const status = [
    `${tool} changed the document, but another part of the editor also changed the new content in the same step. Thus the result cannot give the refs of all new blocks. Do not call ${tool} again for this change.`,
  ]
  if (written.removed.length > 0) status.push(invalidRefs(written.removed))
  const known = written.written
  if (known.length === 1)
    status.push(`The known ref of the new blocks is ${known[0]!.ref}.`)
  else if (known.length > 1)
    status.push(`The known refs of the new blocks are ${refList(known)}.`)
  status.push(
    `Read this part of the document again${hint} before you change it.`
  )
  return ok(formatResult(status))
}

/// The result for a change that is in the document, after an error.
function appliedResult(
  tool: string,
  error: unknown,
  written: Written | undefined,
  hint: string
): AgentToolResult {
  const reason = errorReason(error)
  const status = [
    `${tool} changed the document. An internal error occurred after the change, so the result has no other details: ${reason}. Do not call ${tool} again for this change.`,
  ]
  if (written && written.removed.length > 0)
    status.push(invalidRefs(written.removed))
  const blocks = written?.written ?? []
  if (blocks.length === 0)
    status.push(`Read the document again${hint} before you change it.`)
  else if (blocks.length === 1)
    status.push(
      `Read block ${blocks[0]!.ref}${hint || ' again'} before you change it.`
    )
  else
    status.push(
      `Read the blocks ${refList(blocks)}${hint || ' again'} before you change them.`
    )
  return ok(formatResult(status))
}

/// A list of refs for a message, such as `b3, b4 and b5`.
export function refList(
  items: readonly (string | Pick<BlockRefEntry, 'ref'>)[]
): string {
  const refs = items.map((item) => (typeof item === 'string' ? item : item.ref))
  if (refs.length <= 1) return refs.join('')
  return `${refs.slice(0, -1).join(', ')} and ${refs[refs.length - 1]}`
}

/// The status line for refs that a write removed.
export function invalidRefs(refs: readonly string[]): string {
  return refs.length === 1
    ? `The ref ${refs[0]} is no longer valid.`
    : `The refs ${refList(refs)} are no longer valid.`
}

/// `1 block` or `3 blocks`.
export function countBlocks(count: number): string {
  return `${count} block${count === 1 ? '' : 's'}`
}
