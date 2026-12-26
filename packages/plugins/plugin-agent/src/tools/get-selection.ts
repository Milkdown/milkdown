import type { Node, ResolvedPos } from '@milkdown/prose/model'
import type { EditorState, Selection } from '@milkdown/prose/state'

import { serializerCtx } from '@milkdown/core'
import { Fragment } from '@milkdown/prose/model'

import type { JSONSchema } from '../types'
import type { Block, ToolFactory } from './context'

import { checkObject } from '../__internal__/input'
import { ok } from '../__internal__/result'
import {
  blockFormatDescription,
  blockSeparator,
  cutText,
  dataDescription,
  formatBlock,
  formatResult,
} from '../format'
import { getBlocks, invalidInput } from './context'

const name = 'get_selection'

const inputSchema: JSONSchema = {
  type: 'object',
  properties: {},
  additionalProperties: false,
}

/// The tool that returns the selection of the user.
export const getSelection: ToolFactory = (context) => ({
  name,
  readOnly: true,
  inputSchema,
  description: [
    'Get the current selection of the user in the editor.',
    'Use it when the user talks about "this", "the selection" or "here".',
    'The status lines give the refs of the first and the last top-level block that has selected content.',
    'When the selection is not empty, the selected content follows as Markdown, without markers. It can start or end inside a block. A selection of table cells gives a Markdown table, or the text of the cells when the cells do not make a valid table.',
    'When the selection is empty, the status line gives the block of the cursor, and the full block follows in the same format as read_document.',
    blockFormatDescription,
    dataDescription,
  ].join(' '),
  run: (raw) => {
    const input = checkObject(raw, inputSchema)
    if (!input.ok) return invalidInput(name, input.error)

    const state = context.getState()
    const blocks = getBlocks(state)
    const { selection, doc } = state
    const serializer = context.ctx.get(serializerCtx)

    // A schema can allow a document with no blocks.
    if (blocks.length === 0)
      return ok(
        formatResult(
          [
            'The document is empty. It has no blocks, so the selection has no content.',
          ],
          ''
        )
      )

    if (selection.empty) {
      const block = blocks[blockIndex(selection.$from, 'start', doc)]!
      const markdown = context.serializeBlock(doc, block.index)
      const formatted = formatBlock(block.ref, markdown)
      const body = cutText(formatted, context.maxReadChars)
      context.markRead([block], { full: body === formatted })
      const status = [
        `The selection is empty. The cursor is in block ${block.ref}. The block follows.`,
      ]
      if (body !== formatted) status.push(cutStatus(formatted.length, body))
      return ok(formatResult(status, body))
    }

    const segments = isCellSelection(selection)
      ? cellSegments(selection, blocks, serializer)
      : textSegments(state, blocks, serializer, context.serializeBlock)
    const first = segments[0]!.block
    const last = segments[segments.length - 1]!.block
    const status = [
      first === last
        ? `The selection is inside block ${first.ref}.`
        : `The selection starts in block ${first.ref} and ends in block ${last.ref}.`,
    ]
    const note = segments.find((segment) => segment.note)?.note
    if (note) status.push(note)

    // Put the segments in the body while they fit. Record only the blocks
    // with content in the body.
    const filled = segments.filter((segment) => segment.markdown)
    const total = filled
      .map((segment) => segment.markdown)
      .join(blockSeparator).length
    const parts: string[] = []
    const full: Block[] = []
    const partial: Block[] = []
    let used = 0
    for (const segment of filled) {
      const separator = parts.length > 0 ? blockSeparator.length : 0
      const part = cutText(
        segment.markdown,
        context.maxReadChars - used - separator
      )
      if (!part) break
      parts.push(part)
      used += separator + part.length
      if (
        part === segment.markdown &&
        part === context.serializeBlock(doc, segment.block.index)
      )
        full.push(segment.block)
      else partial.push(segment.block)
      if (part !== segment.markdown) break
    }
    context.markRead(full, { full: true })
    context.markRead(partial, { full: false })

    const body = parts.join(blockSeparator)
    if (!body) {
      status.push('The selected content has no Markdown text.')
      return ok(formatResult(status))
    }
    if (!note)
      status.push(
        'The selected content follows as Markdown. It is not a full block, so it has no marker.'
      )
    if (used < total) status.push(cutStatus(total, body))
    return ok(formatResult(status, body))
  },
})

/// The part of the selection in one top-level block.
interface Segment {
  readonly block: Block
  /// The markdown of the part. It is empty when the part has no content.
  readonly markdown: string
  /// A status line about the format of `markdown`.
  readonly note?: string
}

/// The segments of a text, node or all selection: one for each top-level
/// block that the selection touches. A block at the start or the end
/// that has no selected content is not in the list, for example the
/// block after a selection that ends at the start of that block.
///
/// A block with all of its content in the selection gets its markdown in
/// the document, from `serializeBlock`. This markdown can differ from the
/// markdown of the block alone, for example for a list right after a list
/// with the same marker. A read record compares with the markdown in the
/// document.
function textSegments(
  state: EditorState,
  blocks: readonly Block[],
  serializer: (doc: Node) => string,
  serializeBlock: (doc: Node, index: number) => string
): Segment[] {
  const { doc, selection } = state
  const { from, to } = selection
  const firstIndex = blockIndex(selection.$from, 'start', doc)
  const lastIndex = Math.max(firstIndex, blockIndex(selection.$to, 'end', doc))
  const segments: Segment[] = []
  let pos = positionOf(doc, firstIndex)
  for (let i = firstIndex; i <= lastIndex; i++) {
    const block = blocks[i]!
    const end = pos + block.node.nodeSize
    const start = Math.max(from, pos)
    const stop = Math.min(to, end)
    const whole =
      start < stop &&
      doc.slice(start, stop).content.eq(Fragment.from(block.node))
    const markdown = whole
      ? serializeBlock(doc, i)
      : serializeSlice(doc, start, stop, serializer)
    segments.push({ block, markdown })
    pos = end
  }

  // Drop the first block when the selection starts at its end, and the
  // last block when the selection ends at its start. Keep one block.
  // Check the text, not the markdown: the markdown of an empty part of a
  // heading or a list item is not empty, for example `#` or `-`.
  const isEmpty = (a: number, b: number) =>
    doc.textBetween(a, b, '', '\ufffc') === ''
  const { $from } = selection
  const firstEnd =
    positionOf(doc, firstIndex) + blocks[firstIndex]!.node.nodeSize
  if (
    segments.length > 1 &&
    $from.parentOffset === $from.parent.content.size &&
    isEmpty(from, firstEnd)
  )
    segments.shift()
  if (
    segments.length > 1 &&
    selection.$to.parentOffset === 0 &&
    isEmpty(positionOf(doc, lastIndex), to)
  )
    segments.pop()
  return segments
}

/// The position before the top-level block at `index`.
function positionOf(doc: Node, index: number): number {
  let pos = 0
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize
  return pos
}

/// The shape of a cell selection of prosemirror-tables. A duck check, so
/// that this package does not depend on prosemirror-tables.
interface CellSelectionLike extends Selection {
  readonly $anchorCell: ResolvedPos
  readonly $headCell: ResolvedPos
}

function isCellSelection(selection: Selection): selection is CellSelectionLike {
  return '$anchorCell' in selection && '$headCell' in selection
}

/// The segment of a cell selection. `selection.content()` has the
/// selected rows, or the full table when all cells are selected. Wrap
/// the rows in the node that holds them, such as a table, so that the
/// serializer gives a table. When this node cannot hold the rows, for
/// example rows without the header row of a markdown table, give the
/// text of each cell.
function cellSegments(
  selection: CellSelectionLike,
  blocks: readonly Block[],
  serializer: (doc: Node) => string
): Segment[] {
  const block = blocks[selection.$anchorCell.index(0)]!
  const { content } = selection.content()
  const $cell = selection.$anchorCell
  const schema = $cell.doc.type.schema

  let wrapper: Node | null = null
  const child = content.firstChild
  if (child && content.childCount === 1 && child.type.spec.group === 'block')
    wrapper = schema.topNodeType.createAndFill(null, content)
  for (let depth = $cell.depth; !wrapper && depth > 0; depth--) {
    const holder = $cell.node(depth)
    if (!holder.type.validContent(content)) continue
    wrapper = schema.topNodeType.createAndFill(null, holder.copy(content))
  }
  if (wrapper) return [{ block, markdown: trimNewline(serializer(wrapper)) }]

  const rows: string[] = []
  content.forEach((row) => {
    const cells: string[] = []
    row.forEach((cell) => cells.push(cell.textContent))
    rows.push(cells.join(' | '))
  })
  return [
    {
      block,
      markdown: rows.join('\n'),
      note: 'The selected cells follow as plain text: one line for each row, with " | " between two cells.',
    },
  ]
}

/// The index of the top-level block at a position. A position between
/// two top-level blocks belongs to the block after it for `start`, and
/// to the block before it for `end`.
function blockIndex(
  $pos: ResolvedPos,
  side: 'start' | 'end',
  doc: Node
): number {
  let index = $pos.index(0)
  if ($pos.depth === 0 && side === 'end') index--
  return Math.min(Math.max(index, 0), doc.childCount - 1)
}

/// The status line for a body that is cut.
function cutStatus(total: number, body: string): string {
  return `The content has ${total} characters, more than the limit. The result shows only the first ${body.length} characters. Call read_document to read the blocks.`
}

function trimNewline(output: string): string {
  return output.endsWith('\n') ? output.slice(0, -1) : output
}

/// Serialize the content between `from` and `to` as markdown. A
/// selection of blocks serializes through a doc node that wraps the
/// content. An inline selection needs a paragraph first, because a doc
/// node cannot hold inline content. The paragraph keeps marks such as
/// bold or a link in the markdown. Without a paragraph type, the result
/// is the plain text.
function serializeSlice(
  doc: Node,
  from: number,
  to: number,
  serializer: (doc: Node) => string
): string {
  if (from >= to) return ''
  const { content } = doc.slice(from, to)
  const { schema } = doc.type
  let wrapper = schema.topNodeType.createAndFill(null, content)
  if (!wrapper) {
    const paragraph = schema.nodes.paragraph?.createAndFill(null, content)
    if (paragraph) wrapper = schema.topNodeType.createAndFill(null, paragraph)
  }
  if (!wrapper) return doc.textBetween(from, to, '\n\n')
  return trimNewline(serializer(wrapper))
}
