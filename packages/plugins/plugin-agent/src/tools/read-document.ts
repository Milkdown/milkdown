import type { JSONSchema } from '../types'
import type { Block, ToolFactory } from './context'

import { checkInteger, checkObject, checkString } from '../__internal__/input'
import { ok } from '../__internal__/result'
import {
  blockFormatDescription,
  blockSeparator,
  cutText,
  dataDescription,
  formatBlock,
  formatMarker,
  formatResult,
} from '../format'
import { findBlock, getBlocks, invalidInput } from './context'

const name = 'read_document'

/// The smallest value of `max_chars`.
const minChars = 100

/// The tool that reads a range of blocks as markdown.
export const readDocument: ToolFactory = (context) => {
  const { maxReadChars } = context
  const properties = {
    from: {
      type: 'string',
      description:
        'The ref of the first block to read, such as "b7". The default is the first block of the document.',
    },
    to: {
      type: 'string',
      description:
        'The ref of the last block to read. The result includes this block. The default is the last block of the document.',
    },
    offset: {
      type: 'integer',
      minimum: 0,
      default: 0,
      description:
        'A number of characters into the Markdown of the "from" block, without its marker. The result starts at this character. Use it only with "from", to continue inside a block that was cut. The default is 0.',
    },
    max_chars: {
      type: 'integer',
      minimum: minChars,
      maximum: maxReadChars,
      default: maxReadChars,
      description: `The maximum number of characters of blocks and markers in the result. The status lines do not count. The default and the maximum are ${maxReadChars}.`,
    },
  } satisfies Record<string, JSONSchema>
  const inputSchema: JSONSchema = {
    type: 'object',
    properties,
    additionalProperties: false,
  }

  return {
    name,
    readOnly: true,
    inputSchema,
    description: [
      'Read a range of top-level blocks of the document as Markdown.',
      'Call get_outline first to find the part that you need, and read only that part.',
      `A ref such as "b7" identifies one top-level block. A ref does not change when the content of its block changes. A deleted block loses its ref.`,
      'When the blocks do not fit in max_chars, the result stops after the last full block, and a status line gives the ref to continue from.',
      'When the first block alone does not fit, the result shows only a part of it, and a status line gives the call with "offset" that continues inside the block.',
      blockFormatDescription,
      dataDescription,
    ].join(' '),
    run: (raw) => {
      const input = checkObject(raw, inputSchema)
      if (!input.ok) return invalidInput(name, input.error)
      const from = checkString(input.value, 'from', properties.from)
      if (!from.ok) return invalidInput(name, from.error)
      const to = checkString(input.value, 'to', properties.to)
      if (!to.ok) return invalidInput(name, to.error)
      const maxChars = checkInteger(
        input.value,
        'max_chars',
        properties.max_chars
      )
      if (!maxChars.ok) return invalidInput(name, maxChars.error)

      const offset = checkInteger(input.value, 'offset', properties.offset)
      if (!offset.ok) return invalidInput(name, offset.error)
      if (offset.value !== undefined && from.value === undefined)
        return invalidInput(
          name,
          '"offset" needs "from". Give the ref of the block that "offset" counts in.'
        )

      const state = context.getState()
      const blocks = getBlocks(state)
      // A schema can allow a document with no blocks. A ref then gives
      // the `unknown_block` error below.
      if (
        blocks.length === 0 &&
        from.value === undefined &&
        to.value === undefined
      )
        return ok(
          formatResult(['The document is empty. It has no blocks.'], '')
        )
      let first = blocks[0]!
      let last = blocks[blocks.length - 1]!
      if (from.value !== undefined) {
        const found = findBlock(blocks, name, 'from', from.value)
        if (!found.ok) return found.result
        first = found.block
      }
      if (to.value !== undefined) {
        const found = findBlock(blocks, name, 'to', to.value)
        if (!found.ok) return found.result
        last = found.block
      }
      if (first.index > last.index)
        return invalidInput(
          name,
          `"from" (${first.ref}) comes after "to" (${last.ref}) in the document. Swap the two refs.`
        )

      const start = offset.value ?? 0
      const firstMarkdown = context.serializeBlock(state.doc, first.index)
      if (start > 0 && start >= firstMarkdown.length)
        return invalidInput(
          name,
          `"offset" (${start}) is past the end of block ${first.ref}. Its Markdown has ${firstMarkdown.length} characters.`
        )

      const budget = maxChars.value ?? maxReadChars
      const range = blocks.slice(first.index, last.index + 1)
      const { body, shown, cut } = take(range, budget, (block) =>
        block === first
          ? firstMarkdown.slice(start)
          : context.serializeBlock(state.doc, block.index)
      )

      // A block is a full read only when this result has all of it, or
      // when this result and the reads before it cover all of it.
      const partial = start > 0 || cut !== undefined
      context.markRead(
        shown.filter((block) => !partial || block !== first),
        { full: true }
      )
      if (partial)
        context.markReadRange(
          first,
          start,
          start + (cut ? cut.shown : firstMarkdown.length - start),
          firstMarkdown.length
        )

      const lastShown = shown[shown.length - 1]!
      const next = range[shown.length]
      const toPart = to.value === undefined ? '' : `, "to": "${last.ref}"`
      const status = [
        `${shown.length === 1 ? `Block ${lastShown.ref}` : `Blocks ${shown[0]!.ref} to ${lastShown.ref}`}: ${shown.length} of the ${blocks.length} blocks in the document.`,
      ]
      if (start > 0)
        status.push(
          `The result starts at character ${start} of the Markdown of block ${first.ref}.`
        )
      if (cut) {
        // Only the first block of the range can be cut.
        const end = start + cut.shown
        status.push(
          `Block ${first.ref} does not fit in the limit of ${budget} characters. The result shows the characters ${start} to ${end} of its ${firstMarkdown.length} characters of Markdown. To continue inside this block, call ${name} with {"from": "${first.ref}", "offset": ${end}${toPart}}.`
        )
      } else if (next) {
        status.push(
          `The result stopped at the limit of ${budget} characters. To continue, call ${name} with {"from": "${next.ref}"${toPart}}.`
        )
      } else if (last.index === blocks.length - 1) {
        status.push('This is the end of the document.')
      }

      return ok(formatResult(status, body))
    },
  }
}

/// Take blocks from the start of `range` while they fit in `budget`.
/// Take at least one block. When the first block does not fit, cut its
/// markdown. `markdown` gives the markdown to show for each block.
function take(
  range: readonly Block[],
  budget: number,
  markdown: (block: Block) => string
): {
  body: string
  shown: Block[]
  /// For a cut block: the length of the markdown that the result shows.
  cut?: { shown: number }
} {
  const parts: string[] = []
  const shown: Block[] = []
  let used = 0
  for (const block of range) {
    const text = markdown(block)
    const formatted = formatBlock(block.ref, text)
    const cost =
      (parts.length > 0 ? blockSeparator.length : 0) + formatted.length
    if (used + cost <= budget) {
      parts.push(formatted)
      shown.push(block)
      used += cost
      continue
    }
    if (parts.length > 0) break

    // The first block does not fit. Keep its marker line, and cut the
    // markdown after it.
    const head = `${formatMarker(block.ref)}\n`
    const part = cutText(text, Math.max(0, budget - head.length))
    return {
      body: head + part,
      shown: [block],
      cut: { shown: part.length },
    }
  }
  return { body: parts.join(blockSeparator), shown }
}
