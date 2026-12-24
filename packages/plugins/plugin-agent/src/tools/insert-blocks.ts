import type { JSONSchema } from '../types'
import type { ToolFactory } from './context'

import { checkObject, checkString } from '../__internal__/input'
import { ok } from '../__internal__/result'
import { dataDescription, formatResult } from '../format'
import { findBlock, getBlocks, invalidInput } from './context'
import {
  checkWriteSize,
  countBlocks,
  findWritten,
  fitBlocks,
  listDescription,
  lockedDescription,
  lockedResult,
  parseBlocks,
  refList,
  replaceBlocks,
  storedForm,
  writeResultDescription,
} from './write'

const name = 'insert_blocks'

/// The tool that inserts new blocks after a block.
export const insertBlocks: ToolFactory = (context) => {
  const properties = {
    after: {
      type: 'string',
      description:
        'The ref of the block to insert after, such as "b7". Use "start" to insert before the first block of the document.',
    },
    markdown: {
      type: 'string',
      minLength: 1,
      maxLength: context.maxWriteChars,
      description: `The Markdown to insert, as one or more blocks. Do not include marker lines such as [b7]. The maximum is ${context.maxWriteChars} characters.`,
    },
  } satisfies Record<string, JSONSchema>
  const inputSchema: JSONSchema = {
    type: 'object',
    properties,
    required: ['after', 'markdown'],
    additionalProperties: false,
  }

  return {
    name,
    readOnly: false,
    inputSchema,
    description: [
      'Insert new top-level blocks after a block, or at the start of the document.',
      'It does not need an earlier read. It does not change the blocks around the new blocks. The new blocks get new refs.',
      listDescription,
      writeResultDescription,
      lockedDescription,
      dataDescription,
    ].join(' '),
    run: (raw) => {
      const input = checkObject(raw, inputSchema)
      if (!input.ok) return invalidInput(name, input.error)
      const after = checkString(input.value, 'after', properties.after)
      if (!after.ok) return invalidInput(name, after.error)
      const markdownInput = checkString(input.value, 'markdown', {})
      if (!markdownInput.ok) return invalidInput(name, markdownInput.error)
      // `checkObject` makes sure that both properties are set.
      const markdown = markdownInput.value!
      const tooLarge = checkWriteSize(context, name, 'markdown', markdown)
      if (tooLarge) return tooLarge

      const state = context.getState()
      const blocks = getBlocks(state)
      let index = 0
      let place = 'at the start of the document'
      if (after.value!.trim() !== 'start') {
        const found = findBlock(blocks, name, 'after', after.value!)
        if (!found.ok) return found.result
        index = found.block.index + 1
        place = `after block ${found.block.ref}`
      }

      const parsed = parseBlocks(
        context,
        name,
        'markdown',
        markdown,
        state,
        index,
        index
      )
      if (!parsed.ok) return parsed.result
      if (parsed.content.childCount === 0)
        return invalidInput(
          name,
          '"markdown" has no content. Give the Markdown of at least one block.'
        )
      const fit = fitBlocks(state, name, index, index, parsed.content)
      if (!fit.ok) return fit.result

      // The content is not empty, so the transaction is not null.
      const tr = replaceBlocks(state, index, index, fit.content)!
      if (!context.dispatch(tr)) return lockedResult(name)

      const next = context.getState()
      const { written } = findWritten(
        blocks,
        index,
        index,
        fit.content.childCount,
        next
      )
      context.markRead(written, { full: true })

      const stored = storedForm(context, next, written, markdown)
      return ok(
        formatResult(
          [
            `Inserted ${countBlocks(written.length)} ${place}: ${refList(written)}.`,
            ...stored.status,
          ],
          stored.body
        )
      )
    },
  }
}
