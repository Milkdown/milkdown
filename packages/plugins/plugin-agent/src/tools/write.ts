import type { Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'

import { parserCtx } from '@milkdown/core'
import { Fragment, Slice } from '@milkdown/prose/model'

import type { AgentToolResult, BlockRefEntry } from '../types'
import type { Block, ToolContext } from './context'

import { fail } from '../__internal__/result'
import { getBlockRefs } from '../block-refs'
import {
  blockSeparator,
  cutText,
  formatBlock,
  formatMarker,
  formatResult,
  normalizeMarkdown,
} from '../format'
import { findBlock, getBlocks, invalidInput } from './context'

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
  'When the editor is locked, for example while the user reviews other changes, the result is an editor_locked error and the document does not change. Then stop and tell the user.'

/// The position before the top-level block at `index`, or after the
/// last block when `index` is the number of blocks.
function blockPos(doc: Node, index: number): number {
  let pos = 0
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize
  return pos
}

/// Check the size of a text that a tool writes.
export function checkWriteSize(
  context: ToolContext,
  tool: string,
  key: string,
  text: string
): AgentToolResult | undefined {
  if (text.length <= context.maxWriteChars) return undefined
  return invalidInput(
    tool,
    `"${key}" has ${text.length} characters, more than the limit of ${context.maxWriteChars}. Split the change into several smaller calls.`
  )
}

const markerLine = /^\[b\d+\]$/

/// The result of `parseInContext`.
type Parsed = { ok: true; content: Fragment } | { ok: false; reason: string }

/// Parse `markdown` into the top-level blocks that replace the blocks
/// from index `from` to index `to` (not included) of `state`.
///
/// Markdown can depend on other parts of the document, for example a
/// footnote reference on its definition. Thus the function parses the
/// markdown together with the markdown of the other blocks: the
/// markdown, a blank line, a paragraph with a token that occurs nowhere
/// else, a blank line, and the other blocks. The blocks before the
/// paragraph with the token are the result. The blocks of the range are
/// not in the context, because the result replaces them.
///
/// When the result has no such paragraph, for example because the
/// markdown has a code fence that is not closed, the function parses
/// the markdown alone. Markdown with only white space gives no blocks.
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
  while (
    markdown.includes(`milkdownagentend${n}`) ||
    around.includes(`milkdownagentend${n}`)
  )
    n++
  const token = `milkdownagentend${n}`

  try {
    const parsed = parser(`${markdown}\n\n${token}\n\n${around}`)
    if (parsed && parsed.type === topNodeType) {
      const blocks: Node[] = []
      for (const child of parsed.children) {
        if (isToken(child, token))
          return { ok: true, content: Fragment.fromArray(blocks) }
        blocks.push(child)
      }
    }
  } catch {
    // Parse the markdown alone below.
  }

  let parsed: Node | null | undefined
  try {
    parsed = parser(markdown)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return {
      ok: false,
      reason: `the parser failed with the error "${reason}".`,
    }
  }
  if (!parsed || parsed.type !== topNodeType)
    return { ok: false, reason: 'the parser did not return a document.' }
  return { ok: true, content: parsed.content }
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

/// `true` for a paragraph that has only the text `token`.
function isToken(node: Node, token: string): boolean {
  const text = node.firstChild
  return (
    node.isTextblock &&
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
  const parseFailed = (reason: string) => ({
    ok: false as const,
    result: fail(
      'parse_failed',
      `${tool} could not use the Markdown: ${reason} The document did not change. Check the Markdown, then call ${tool} again.`
    ),
  })

  const parsed = parseInContext(context, state, from, to, markdown)
  if (!parsed.ok) return parseFailed(parsed.reason)
  const { content } = parsed
  try {
    content.forEach((node) => node.check())
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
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
/// included) of `blocks`. The blocks around this range keep their refs,
/// so the written blocks are the blocks between them. `count` is the
/// number of blocks that the write put there. A plugin can add a block in
/// the same dispatch, such as a trailing paragraph at the end of the
/// document. Thus the written blocks are at most the first `count`
/// blocks. `removed` has the refs of the range that are not in the new
/// state.
export function findWritten(
  blocks: readonly Block[],
  from: number,
  to: number,
  count: number,
  state: EditorState
): { written: Block[]; removed: string[] } {
  const next = getBlocks(state)
  const before = blocks[from - 1]?.ref
  const after = blocks[to]?.ref
  let start =
    before === undefined ? 0 : next.findIndex((b) => b.ref === before) + 1
  let end =
    after === undefined ? next.length : next.findIndex((b) => b.ref === after)
  // A plugin can remove a block around the range in the same dispatch.
  // Then count the blocks from the ends.
  if (start === 0 && before !== undefined) start = from
  if (end < 0) end = next.length - (blocks.length - to)
  const written = next.slice(
    start,
    Math.min(Math.max(start, end), start + count)
  )

  const refs = new Set(getBlockRefs(state).map((entry) => entry.ref))
  const removed = blocks
    .slice(from, to)
    .map((block) => block.ref)
    .filter((ref) => !refs.has(ref))
  return { written, removed }
}

/// The status lines and the body about the stored form of the written
/// blocks. When the stored markdown is the same as `expected` after
/// normalization, there is no body.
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

/// The result for a transaction that the editor did not accept.
export function lockedResult(tool: string): AgentToolResult {
  return fail(
    'editor_locked',
    `The editor did not accept the change of ${tool}, so the document did not change. The editor is locked now, for example while the user reviews other changes or while text streams into it. Do not try again now. Stop changing the document, and tell the user that the editor is locked.`
  )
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
