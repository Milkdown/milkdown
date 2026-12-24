import type { Node } from '@milkdown/prose/model'

import type { JSONSchema } from '../types'
import type { Block, ToolContext, ToolFactory } from './context'

import { checkObject } from '../__internal__/input'
import { ok } from '../__internal__/result'
import {
  blockSeparator,
  cutText,
  dataDescription,
  formatBlock,
  formatMarker,
  formatResult,
} from '../format'
import { getBlocks, invalidInput } from './context'

const name = 'get_outline'

/// The number of blocks to list for a document without headings.
const previewBlocks = 10
/// The number of characters of markdown in the preview of a block.
const previewChars = 80

const inputSchema: JSONSchema = {
  type: 'object',
  properties: {},
  additionalProperties: false,
}

/// The tool that returns the heading tree of the document.
export const getOutline: ToolFactory = (context) => ({
  name,
  readOnly: true,
  inputSchema,
  description: [
    'Get the outline of the document: the tree of its top-level headings.',
    `Each line has the ref of a heading, such as ${formatMarker('b7')}, the Markdown of the heading, and the size of its section.`,
    'A section starts at its heading and ends before the next heading of the same or a higher level.',
    'The size counts in the same way as max_chars of read_document: the characters of the blocks and of their markers.',
    'Indentation shows the tree. Headings inside other blocks, such as in a list or a quote, are not in the outline.',
    'For a document without headings, the result lists the first blocks with a short preview.',
    'The first status line gives the number of blocks, the total size, and the refs of the first and the last block.',
    dataDescription,
  ].join(' '),
  run: (raw) => {
    const input = checkObject(raw, inputSchema)
    if (!input.ok) return invalidInput(name, input.error)

    const state = context.getState()
    const { doc } = state
    const blocks = getBlocks(state)
    // `prefix[i]` is the size of the blocks before index `i`, without
    // separators.
    const prefix = [0]
    for (const block of blocks) {
      const size = formatBlock(
        block.ref,
        context.serializeBlock(doc, block.index)
      ).length
      prefix.push(prefix[prefix.length - 1]! + size)
    }
    const sizeOf = (start: number, end: number) =>
      prefix[end]! -
      prefix[start]! +
      blockSeparator.length * Math.max(0, end - start - 1)

    const headings = blocks.filter((block) => headingLevel(block) > 0)
    const first = blocks[0]
    const last = blocks[blocks.length - 1]
    // A schema can allow a document with no blocks.
    if (!first || !last)
      return ok(formatResult(['The document is empty. It has no blocks.'], ''))
    const summary = `The document has ${count(blocks.length, 'block')} (${span(first, last)}) and ${sizeOf(0, blocks.length)} characters.`

    if (headings.length === 0)
      return ok(listBlocks(context, doc, blocks, summary, sizeOf))

    const status = [`${summary} It has ${count(headings.length, 'heading')}.`]
    const firstHeading = headings[0]!
    if (firstHeading.index > 0)
      status.push(
        `Before the first heading: ${count(firstHeading.index, 'block')} (${span(first, blocks[firstHeading.index - 1]!)}), ${sizeOf(0, firstHeading.index)} characters.`
      )

    // For each heading: the depth in the tree and the index of the block
    // after its section. A stack holds the open headings.
    const depths: number[] = []
    const ends: number[] = []
    const open: number[] = []
    for (const [i, heading] of headings.entries()) {
      const level = headingLevel(heading)
      while (
        open.length > 0 &&
        headingLevel(headings[open[open.length - 1]!]!) >= level
      )
        ends[open.pop()!] = heading.index
      depths[i] = open.length
      open.push(i)
    }
    for (const i of open) ends[i] = blocks.length

    const lines: string[] = []
    const full: Block[] = []
    const partial: Block[] = []
    let used = 0
    for (const [i, heading] of headings.entries()) {
      const depth = depths[i]!
      const end = ends[i]!
      const markdown = context.serializeBlock(doc, heading.index)
      const text = markdown.replace(/\n/g, ' ')
      const line = `${'  '.repeat(depth)}${formatMarker(heading.ref)} ${text} (${sizeOf(heading.index, end)} characters, ${count(end - heading.index, 'block')})`
      if (used + line.length + 1 > context.maxReadChars) {
        status.push(
          `The outline stopped at the limit of ${context.maxReadChars} characters after ${count(lines.length, 'heading')}. The headings from ${heading.ref} on are not shown. Call read_document with {"from": "${heading.ref}"} to read the content of the blocks from that ref.`
        )
        break
      }
      lines.push(line)
      // A heading with a newline is not shown as its exact markdown.
      if (text === markdown) full.push(heading)
      else partial.push(heading)
      used += line.length + 1
    }
    context.markRead(full, { full: true })
    context.markRead(partial, { full: false })

    return ok(formatResult(status, lines.join('\n')))
  },
})

/// The level of a heading block, or 0 when the block is not a heading.
function headingLevel(block: Block): number {
  const { node } = block
  if (node.type.name !== 'heading') return 0
  const { level } = node.attrs
  return typeof level === 'number' && level > 0 ? level : 0
}

function span(first: Block, last: Block) {
  return first === last ? first.ref : `${first.ref} to ${last.ref}`
}

function count(value: number, noun: string) {
  return `${value} ${noun}${value === 1 ? '' : 's'}`
}

/// The status sentence that says how many preview lines follow.
function followText(lines: number, maxReadChars: number) {
  if (lines === 0)
    return `No block preview fits in the limit of ${maxReadChars} characters.`
  if (lines === 1) return 'The first block follows.'
  return `The first ${lines} blocks follow.`
}

/// The outline of a document without headings: the first blocks with a
/// preview of each one. The lines stay in the read budget. The preview of
/// the first block is cut to fit when that is possible. When the line
/// does not fit with an empty preview, the result has no preview line.
function listBlocks(
  context: ToolContext,
  doc: Node,
  blocks: readonly Block[],
  summary: string,
  sizeOf: (start: number, end: number) => number
): string {
  const { maxReadChars } = context
  const full: Block[] = []
  const partial: Block[] = []
  const lines: string[] = []
  let used = 0
  let stoppedAt: Block | undefined
  for (const block of blocks.slice(0, previewBlocks)) {
    const markdown = context.serializeBlock(doc, block.index)
    const separator = lines.length > 0 ? 1 : 0
    const room = maxReadChars - used - separator
    const lineOf = (chars: number) => {
      const preview = cutText(markdown, chars)
      const cut = preview.length < markdown.length
      const quoted = JSON.stringify(preview)
      const line = `${formatMarker(block.ref)} ${block.node.type.name}, ${sizeOf(block.index, block.index + 1)} characters: ${quoted}${cut ? '…' : ''}`
      // The read is full only when the line shows the exact markdown. A
      // preview with an escape, such as a newline, is not the exact text.
      return { line, exact: !cut && quoted === `"${preview}"` }
    }
    let chars = previewChars
    let item = lineOf(chars)
    // Cut the preview of the first line until the line fits.
    while (lines.length === 0 && item.line.length > room && chars > 0)
      item = lineOf(--chars)
    if (item.line.length > room) {
      stoppedAt = block
      break
    }
    lines.push(item.line)
    used += separator + item.line.length
    if (item.exact) full.push(block)
    else partial.push(block)
  }
  context.markRead(full, { full: true })
  context.markRead(partial, { full: false })

  const status = [`${summary} It has no headings.`]
  const next = blocks[lines.length]
  const limit = stoppedAt
    ? ` The list stopped at the limit of ${maxReadChars} characters. The blocks from ${stoppedAt.ref} on are not shown.`
    : ''
  status.push(
    next
      ? `${followText(lines.length, maxReadChars)}${limit} Call read_document to read the blocks, or call it with {"from": "${next.ref}"} to read the content of the blocks from that ref.`
      : 'All blocks follow. Call read_document to read the blocks.'
  )
  return formatResult(status, lines.join('\n'))
}
