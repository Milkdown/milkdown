import type { JSONSchema } from '../types'
import type { ToolFactory } from './context'

import { checkObject, checkString } from '../__internal__/input'
import { dataDescription, formatResult } from '../format'
import { getBlocks, invalidInput } from './context'
import {
  checkApproved,
  checkStale,
  checkWriteSize,
  commitWrite,
  countBlocks,
  findRange,
  fitBlocks,
  invalidRefs,
  listDescription,
  lockedDescription,
  parseBlocks,
  readFirstDescription,
  refList,
  replaceBlocks as replaceRange,
  storedForm,
  writeResultDescription,
  unchangedResult,
} from './write'

const name = 'replace_blocks'

/// The tool that replaces a range of blocks with new markdown.
export const replaceBlocks: ToolFactory = (context) => {
  const properties = {
    from: {
      type: 'string',
      description: 'The ref of the first block to replace, such as "b7".',
    },
    to: {
      type: 'string',
      description:
        'The ref of the last block to replace. The range includes this block. The default is "from": replace only one block.',
    },
    markdown: {
      type: 'string',
      minLength: 1,
      maxLength: context.maxWriteChars,
      description: `The new Markdown for the range, as one or more blocks. Do not include marker lines such as [b7]. The maximum is ${context.maxWriteChars} characters.`,
    },
  } satisfies Record<string, JSONSchema>
  const inputSchema: JSONSchema = {
    type: 'object',
    properties,
    required: ['from', 'markdown'],
    additionalProperties: false,
  }

  return {
    name,
    readOnly: false,
    inputSchema,
    description: [
      'Replace a range of top-level blocks with new Markdown.',
      'Use it to write one or more full blocks again. For a change inside one block, use edit_block. Do not replace the full document to make a small change.',
      readFirstDescription(name),
      'The new Markdown can have more or fewer blocks than the range. The new blocks take the refs of the old blocks in order where possible. The other new blocks get new refs.',
      listDescription,
      'An empty markdown is an error. To delete blocks, use delete_blocks.',
      writeResultDescription,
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
      const markdownInput = checkString(input.value, 'markdown', {})
      if (!markdownInput.ok) return invalidInput(name, markdownInput.error)
      // `checkObject` makes sure that `from` and `markdown` are set.
      const markdown = markdownInput.value!
      const tooLarge = checkWriteSize(context, name, 'markdown', markdown)
      if (tooLarge) return tooLarge

      const state = context.getState()
      const blocks = getBlocks(state)
      const found = findRange(blocks, name, from.value!, to.value)
      if (!found.ok) return found.result
      const { range } = found
      const first = range[0]!
      const last = range[range.length - 1]!
      const start = first.index
      const end = last.index + 1

      const parsed = parseBlocks(
        context,
        name,
        'markdown',
        markdown,
        state,
        start,
        end
      )
      if (!parsed.ok) return parsed.result
      if (parsed.content.childCount === 0)
        return invalidInput(
          name,
          '"markdown" has no content. To delete blocks, call delete_blocks.'
        )

      const moved = checkApproved(context, state, approved, range, name)
      if (moved) return moved
      const stale = checkStale(context, state, range, name)
      if (stale) return stale

      const fit = fitBlocks(state, name, start, end, parsed.content)
      if (!fit.ok) return fit.result
      const span =
        first === last
          ? `block ${first.ref}`
          : `blocks ${first.ref} to ${last.ref}`
      const tr = replaceRange(state, start, end, fit.content)
      if (!tr)
        return unchangedResult(
          context,
          name,
          `The document did not change: the new Markdown gives the same content as ${span}.`
        )
      const place = {
        blocks,
        from: start,
        to: end,
        content: fit.content,
      }
      return commitWrite(context, name, raw, tr, place, true, (result) => {
        const { state: next, written, removed } = result
        const status = [
          `Replaced ${span} with ${countBlocks(written.length)}: ${refList(written)}.`,
        ]
        if (removed.length > 0) status.push(invalidRefs(removed))
        const stored = storedForm(context, next, written, markdown)
        return formatResult([...status, ...stored.status], stored.body)
      })
    },
  }
}
