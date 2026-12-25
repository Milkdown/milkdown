import { Fragment } from '@milkdown/prose/model'

import type { JSONSchema } from '../types'
import type { ToolFactory } from './context'

import { checkObject, checkString } from '../__internal__/input'
import { dataDescription } from '../format'
import { getBlocks, invalidInput } from './context'
import {
  checkApproved,
  checkStale,
  commitWrite,
  countBlocks,
  findRange,
  fitBlocks,
  invalidRefs,
  lockedDescription,
  readFirstDescription,
  refList,
  replaceBlocks,
  unchangedResult,
} from './write'

const name = 'delete_blocks'

/// The tool that deletes a range of blocks.
export const deleteBlocks: ToolFactory = (context) => {
  const properties = {
    from: {
      type: 'string',
      description: 'The ref of the first block to delete, such as "b7".',
    },
    to: {
      type: 'string',
      description:
        'The ref of the last block to delete. The range includes this block. The default is "from": delete only one block.',
    },
  } satisfies Record<string, JSONSchema>
  const inputSchema: JSONSchema = {
    type: 'object',
    properties,
    required: ['from'],
    additionalProperties: false,
  }

  return {
    name,
    readOnly: false,
    inputSchema,
    description: [
      'Delete a range of top-level blocks.',
      'To delete only a part of a block, use edit_block.',
      readFirstDescription(name),
      'A document must have one block. When you delete all blocks, the document keeps one empty block, and the result gives its ref.',
      'The result gives the refs that are no longer valid.',
      lockedDescription,
      dataDescription,
    ].join(' '),
    run: (raw, _, approved) => {
      const input = checkObject(raw, inputSchema)
      if (!input.ok) return invalidInput(name, input.error)
      const from = checkString(input.value, 'from', properties.from)
      if (!from.ok) return invalidInput(name, from.error)
      const to = checkString(input.value, 'to', properties.to)
      if (!to.ok) return invalidInput(name, to.error)

      const state = context.getState()
      const blocks = getBlocks(state)
      // `checkObject` makes sure that `from` is set.
      const found = findRange(blocks, name, from.value!, to.value)
      if (!found.ok) return found.result
      const { range } = found
      const first = range[0]!
      const last = range[range.length - 1]!
      const start = first.index
      const end = last.index + 1

      const moved = checkApproved(context, state, approved, range, name)
      if (moved) return moved
      const stale = checkStale(context, state, range, name)
      if (stale) return stale

      const fit = fitBlocks(state, name, start, end, Fragment.empty)
      if (!fit.ok) return fit.result
      const span =
        first === last
          ? `block ${first.ref}`
          : `blocks ${first.ref} to ${last.ref} (${countBlocks(range.length)})`
      const tr = replaceBlocks(state, start, end, fit.content)
      if (!tr)
        return unchangedResult(
          context,
          name,
          `The document did not change: ${span} is the only block of the document, and it is already empty.`
        )

      const place = {
        blocks,
        from: start,
        to: end,
        content: fit.content,
      }
      return commitWrite(context, name, raw, tr, place, true, (result) => {
        const { written, removed } = result
        const status = [`Deleted ${span}.`]
        if (removed.length > 0) status.push(invalidRefs(removed))
        if (fit.filled)
          status.push(
            `A document must have one block, so the document now has one empty block: ${refList(written)}.`
          )
        return status.join('\n')
      })
    },
  }
}
